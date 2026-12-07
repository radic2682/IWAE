import { describe, expect, it, vi } from 'vitest'
import { BlobUrlCache } from './blobUrlCache'

function setup(options: { maxBytes?: number; maxEntries?: number; recheckMs?: number } = {}) {
  const revoke = vi.fn()
  let clock = 0
  const cache = new BlobUrlCache({ maxBytes: options.maxBytes ?? 100, maxEntries: options.maxEntries ?? 10, recheckMs: options.recheckMs ?? 0, revoke, now: () => clock })
  let n = 0
  const stamps = new Map<string, string>()
  const loader = vi.fn(async (bytes: number) => ({ url: `blob:${++n}`, bytes }))
  const get = (key: string, bytes = 10) => cache.get(key, async () => stamps.get(key) ?? 's1', () => loader(bytes))
  return { cache, revoke, get, loader, stamps, tick: (ms: number) => { clock += ms } }
}

describe('BlobUrlCache', () => {
  it('같은 키는 한 번만 읽는다', async () => {
    const { get, loader } = setup()
    const a = await get('a')
    expect(await get('a')).toBe(a)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('읽는 중인 일을 겹쳐 시작하지 않는다', async () => {
    const { get, loader } = setup()
    const [a, b] = await Promise.all([get('a'), get('a')])
    expect(a).toBe(b)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('바이트 합이 넘으면 오래된 것을 revoke 한다', async () => {
    const { get, revoke, cache } = setup({ maxBytes: 25 })
    const a = await get('a')
    await get('b')
    await get('c')
    expect(revoke).toHaveBeenCalledWith(a)
    expect(cache.bytes).toBe(20)
  })

  it('개수가 넘으면 오래된 것을 revoke 한다', async () => {
    const { get, revoke, cache } = setup({ maxEntries: 2 })
    const a = await get('a')
    await get('b')
    await get('a')
    const c = await get('c')
    expect(revoke).toHaveBeenCalledTimes(1)
    expect(revoke).not.toHaveBeenCalledWith(a)
    expect(c).toBeTruthy()
    expect(cache.size).toBe(2)
  })

  it('수정 시각이 바뀌면 옛 주소를 revoke 하고 다시 읽는다', async () => {
    const { get, revoke, stamps, loader } = setup()
    const a = await get('a')
    stamps.set('a', 's2')
    const b = await get('a')
    expect(b).not.toBe(a)
    expect(revoke).toHaveBeenCalledWith(a)
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('확인한 지 얼마 안 됐으면 stamp 를 다시 보지 않는다', async () => {
    const { cache, loader } = setup({ recheckMs: 1000 })
    const probe = vi.fn(async () => 's1')
    await cache.get('a', probe, () => loader(10))
    await cache.get('a', probe, () => loader(10))
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('읽기에 실패하면 남기지 않는다', async () => {
    const { cache } = setup()
    expect(await cache.get('a', async () => 's1', async () => null)).toBeNull()
    expect(cache.size).toBe(0)
  })

  it('파일이 사라지면 항목을 버린다', async () => {
    const { cache, revoke, get } = setup()
    const a = await get('a')
    expect(await cache.get('a', async () => { throw new Error('gone') }, async () => null)).toBeNull()
    expect(revoke).toHaveBeenCalledWith(a)
  })
})
