import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTOSAVE_DEBOUNCE_MS, ConflictSignal, MarkdownEditSession, type DiskText, type EditSessionIo } from './markdownEditSession'

function fakeIo(initial: DiskText) {
  let disk = initial
  const writes: string[] = []
  let revision = 0
  const io: EditSessionIo = {
    read: async () => disk,
    write: async (text, _bom, expected) => {
      if (expected !== disk.hash) throw new ConflictSignal('conflict')
      writes.push(text)
      revision += 1
      disk = { text, bom: false, hash: `h${revision}` }
      return disk.hash
    },
  }
  return { io, writes, outside: (text: string) => { revision += 1; disk = { text, bom: false, hash: `x${revision}` } }, get disk() { return disk } }
}

const start: DiskText = { text: '# 처음\n', bom: false, hash: 'h0' }

describe('MarkdownEditSession', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('고치지 않았으면 저장을 눌러도 쓰지 않는다', async () => {
    const fake = fakeIo(start)
    const session = new MarkdownEditSession({ initial: start, io: fake.io })
    await session.saveNow()
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3)
    expect(fake.writes).toEqual([])
    expect(session.state.dirty).toBe(false)
  })

  it('입력이 멎은 뒤 800ms 에 한 번 쓴다(잇따라 치면 미룬다)', async () => {
    const fake = fakeIo(start)
    const saved: string[] = []
    const session = new MarkdownEditSession({ initial: start, io: fake.io, onSaved: (text) => saved.push(text) })
    session.edit(() => '# 처음\n가')
    await vi.advanceTimersByTimeAsync(500)
    session.edit(() => '# 처음\n가나')
    await vi.advanceTimersByTimeAsync(500)
    expect(fake.writes).toEqual([])
    expect(session.state.dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(400)
    expect(fake.writes).toEqual(['# 처음\n가나'])
    expect(saved).toEqual(['# 처음\n가나'])
    expect(session.state.dirty).toBe(false)
  })

  it('저장 단축키는 기다리지 않고 바로 쓴다', async () => {
    const fake = fakeIo(start)
    const session = new MarkdownEditSession({ initial: start, io: fake.io })
    session.edit(() => '바뀜')
    await session.saveNow()
    expect(fake.writes).toEqual(['바뀜'])
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 2)
    expect(fake.writes).toEqual(['바뀜'])
  })

  it('고쳤다가 원래대로 되돌리면 쓰지 않는다', async () => {
    const fake = fakeIo(start)
    const session = new MarkdownEditSession({ initial: start, io: fake.io })
    session.edit(() => '# 처음\n')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 2)
    expect(fake.writes).toEqual([])
    expect(session.state.dirty).toBe(false)
  })

  it('쓰는 사이에 더 친 글도 다시 쓴다', async () => {
    const fake = fakeIo(start)
    let value = 'a'
    const session = new MarkdownEditSession({ initial: start, io: fake.io })
    session.edit(() => value)
    const first = session.saveNow()
    value = 'ab'
    session.edit(() => value)
    await first
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 2)
    expect(fake.writes.at(-1)).toBe('ab')
    expect(session.state.dirty).toBe(false)
  })

  it('쓰지 않은 고침은 text() 로 읽힌다(모드를 바꿀 때 글을 넘긴다)', () => {
    const session = new MarkdownEditSession({ initial: start, io: fakeIo(start).io })
    expect(session.text()).toBe('# 처음\n')
    session.edit(() => '고침')
    expect(session.text()).toBe('고침')
  })

  it('저장 실패는 오류로 남기고 고친 상태를 지킨다', async () => {
    const io: EditSessionIo = { read: async () => start, write: async () => { throw new Error('디스크 가득') } }
    const session = new MarkdownEditSession({ initial: start, io, errorText: (error) => (error as Error).message })
    session.edit(() => '고침')
    await session.saveNow()
    expect(session.state.error).toBe('디스크 가득')
    expect(session.state.dirty).toBe(true)
    expect(session.state.saving).toBe(false)
  })

  describe('밖에서 바뀐 글', () => {
    it('고친 것이 없으면 그쪽 글을 받고 편집 칸을 새로 시작한다', () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      session.externalText('# 밖에서\n')
      expect(session.text()).toBe('# 밖에서\n')
      expect(session.state.revision).toBe(1)
      expect(session.state.conflict).toBeNull()
    })

    it('고치는 중이면 충돌로 띄우고 쓰지 않는다', async () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      session.edit(() => '내 글')
      session.externalText('남의 글')
      expect(session.state.conflict).toEqual({ theirs: '남의 글' })
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3)
      expect(fake.writes).toEqual([])
    })

    it('내가 쓴 글이 감시로 되돌아오는 것은 충돌이 아니다', async () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      session.edit(() => 'A')
      await session.saveNow()
      session.edit(() => 'B')
      await session.saveNow()
      session.externalText('A')
      expect(session.state.conflict).toBeNull()
      expect(session.state.revision).toBe(0)
    })

    it('저장할 때 디스크가 바뀌어 있으면 충돌: 쓰지 않고 그쪽 글을 보여 준다', async () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      session.edit(() => '내 글')
      fake.outside('다른 프로그램이 쓴 글')
      await session.saveNow()
      expect(fake.writes).toEqual([])
      expect(session.state.conflict).toEqual({ theirs: '다른 프로그램이 쓴 글' })
    })

    it('「그쪽 내용 불러오기」는 내 고침을 버린다', async () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      session.edit(() => '내 글')
      fake.outside('남의 글')
      await session.saveNow()
      session.takeTheirs()
      expect(session.text()).toBe('남의 글')
      expect(session.state).toMatchObject({ dirty: false, conflict: null, revision: 1 })
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3)
      expect(fake.writes).toEqual([])
    })

    it('「내 내용으로 덮어쓰기」는 내 글을 쓴다', async () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      session.edit(() => '내 글')
      fake.outside('남의 글')
      await session.saveNow()
      await session.keepMine()
      expect(fake.writes).toEqual(['내 글'])
      expect(session.state).toMatchObject({ dirty: false, conflict: null })
    })

    it('창이 앞으로 올 때 디스크가 바뀌었는지 본다', async () => {
      const fake = fakeIo(start)
      const session = new MarkdownEditSession({ initial: start, io: fake.io })
      fake.outside('밖에서 고침')
      await session.checkDisk()
      expect(session.text()).toBe('밖에서 고침')
      expect(session.state.revision).toBe(1)
    })
  })
})

describe('MarkdownEditSession.adopt', () => {
  it('다른 편집 칸의 글을 지금 글로 삼되 고친 것으로 치지 않는다', async () => {
    const write = vi.fn(async () => 'h2')
    const session = new MarkdownEditSession({ initial: { text: '가', bom: false, hash: 'h1' }, io: { read: async () => null, write } })
    session.adopt('가')
    expect(session.text()).toBe('가')
    expect(session.state.dirty).toBe(false)
    await session.saveNow()
    expect(write).not.toHaveBeenCalled()
  })
  it('채운 글을 고쳤다면 그 글이 저장된다', async () => {
    const write = vi.fn(async () => 'h2')
    const session = new MarkdownEditSession({ initial: { text: '가', bom: false, hash: 'h1' }, io: { read: async () => null, write } })
    session.adopt('가나')
    session.edit(() => '가나다')
    await session.saveNow()
    expect(write).toHaveBeenCalledWith('가나다', false, 'h1')
  })
})

describe('디스크 확인으로 난 충돌', () => {
  it('「덮어쓰기」는 그쪽 글의 해시로 한 번에 덮어쓴다', async () => {
    const written: (string | null)[] = []
    const session = new MarkdownEditSession({
      initial: { text: 'a', bom: false, hash: 'h1' },
      io: { read: async () => ({ text: 'b', bom: false, hash: 'h2' }), write: async (_text, _bom, expected) => { written.push(expected); return 'h3' } },
    })
    session.edit(() => 'mine')
    await session.checkDisk()
    await session.keepMine()
    expect(written).toEqual(['h2'])
    session.dispose()
  })
})
