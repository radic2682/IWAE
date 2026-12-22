/**
 * Markdown 문서 하나의 편집 상태: 고친 글을 잠깐 모았다가 저장하고(자동 저장), 디스크가 밖에서 바뀌었는지 살핀다.
 * 화면(React)과 파일 읽기·쓰기를 모르는 순수한 클래스다(io 와 타이머를 받는다).
 *
 * 지키는 것
 * - 사용자가 고치지 않은 파일은 쓰지 않는다: edit() 이 불린 적이 없거나, 고쳤다가 되돌려 글이 같으면 쓰지 않는다.
 * - 쓸 때는 마지막으로 읽은(쓴) 디스크의 해시를 함께 낸다. 어긋나면 쓰지 않고 충돌로 둔다(저절로 덮지 않는다).
 */

export interface DiskText {
  readonly text: string
  readonly bom: boolean
  readonly hash: string
}

export interface EditSessionIo {
  /** 디스크의 지금 글. 읽을 수 없으면(없다 · UTF-8 이 아니다) null */
  readonly read: () => Promise<DiskText | null>
  /** 쓴 뒤의 해시를 돌려준다. 읽은 뒤 디스크가 바뀌었으면 ConflictSignal 을 던진다 */
  readonly write: (text: string, bom: boolean, expectedHash: string | null) => Promise<string>
}

export class ConflictSignal extends Error {
  override readonly name = 'ConflictSignal'
}

export interface EditSessionState {
  /** 쓰지 않은 고침이 있다 */
  readonly dirty: boolean
  readonly saving: boolean
  /** 디스크의 글이 밖에서 바뀌어 내 고침과 부딪혔다. theirs 는 지금 디스크의 글 */
  readonly conflict: { readonly theirs: string } | null
  /** 저장하다 난 오류 문장 */
  readonly error: string | null
  /** 글을 밖에서 바꿔 끼웠을 때마다 오른다(편집 칸이 새 글로 다시 시작한다) */
  readonly revision: number
}

export interface EditSessionOptions {
  readonly initial: DiskText
  readonly io: EditSessionIo
  /** 입력이 멎은 뒤 저장하기까지(ms) */
  readonly debounceMs?: number
  /** 저장이 끝났다(앱의 문서 글 · 검색 색인을 맞춘다) */
  readonly onSaved?: (text: string) => void
  readonly errorText?: (error: unknown) => string
  readonly timers?: { readonly set: (callback: () => void, ms: number) => unknown; readonly clear: (handle: unknown) => void }
}

export const AUTOSAVE_DEBOUNCE_MS = 800
const RECENT_WRITES = 6

export class MarkdownEditSession {
  private current: string
  private diskText: string
  private hash: string | null
  private bom: boolean
  private provider: (() => string) | null = null
  private timer: unknown = null
  private inFlight: Promise<void> | null = null
  private pending = false
  private disposed = false
  private readonly recent: string[] = []
  private snapshot: EditSessionState = { dirty: false, saving: false, conflict: null, error: null, revision: 0 }
  private readonly listeners = new Set<() => void>()
  private readonly debounceMs: number
  private readonly timers: NonNullable<EditSessionOptions['timers']>

  constructor(private readonly options: EditSessionOptions) {
    this.current = options.initial.text
    this.diskText = options.initial.text
    this.hash = options.initial.hash
    this.bom = options.initial.bom
    this.debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS
    this.timers = options.timers ?? { set: (callback, ms) => globalThis.setTimeout(callback, ms), clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>) }
  }

  // ───── 읽기 ─────
  get state(): EditSessionState { return this.snapshot }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** 지금 글: 아직 쓰지 않은 고침까지 반영한다(편집 칸이 다른 편집 칸으로 넘길 때) */
  text(): string {
    this.pull()
    return this.current
  }

  private patch(next: Partial<EditSessionState>): void {
    this.snapshot = { ...this.snapshot, ...next }
    for (const listener of [...this.listeners]) listener()
  }

  private pull(): void {
    if (this.provider !== null) {
      this.current = this.provider()
    }
  }

  // ───── 고침 ─────
  /** 사용자가 글을 고쳤다. getText 는 저장할 때(또는 text() 를 물을 때) 최신 글을 만든다 */
  edit(getText: () => string): void {
    if (this.disposed) return
    this.provider = getText
    if (!this.snapshot.dirty) this.patch({ dirty: true, error: null })
    this.schedule()
  }

  private schedule(): void {
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = this.timers.set(() => {
      this.timer = null
      void this.saveNow()
    }, this.debounceMs)
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = null
  }

  /** 지금 저장한다(Ctrl+S · 모드를 바꿀 때 · 닫을 때). 고친 것이 없으면 쓰지 않는다 */
  async saveNow(): Promise<void> {
    this.cancelTimer()
    if (this.inFlight !== null) {
      // 쓰는 도중에 또 불렸다: 끝난 뒤 한 번 더
      this.pending = true
      return this.inFlight
    }
    if (!this.snapshot.dirty || this.snapshot.conflict !== null) return
    this.pull()
    if (this.current === this.diskText) {
      // 고쳤다가 되돌렸다: 쓸 것이 없다
      this.provider = null
      this.patch({ dirty: false })
      return
    }
    const text = this.current
    this.patch({ saving: true, error: null })
    const run = (async () => {
      try {
        const hash = await this.options.io.write(text, this.bom, this.hash)
        this.hash = hash
        this.diskText = text
        this.recent.push(text)
        if (this.recent.length > RECENT_WRITES) this.recent.shift()
        this.options.onSaved?.(text)
        // 쓰는 사이 더 고쳤으면 아직 고친 것이다
        this.pull()
        this.patch({ saving: false, dirty: this.current !== this.diskText })
      } catch (error) {
        if (error instanceof ConflictSignal) {
          const disk = await this.options.io.read().catch(() => null)
          if (disk !== null && disk.text === text) {
            this.hash = disk.hash
            this.diskText = text
            this.patch({ saving: false, dirty: false })
          } else if (disk !== null) {
            this.patch({ saving: false, conflict: { theirs: disk.text } })
            this.hash = disk.hash
          } else {
            this.patch({ saving: false, error: this.options.errorText?.(error) ?? String(error) })
          }
        } else {
          this.patch({ saving: false, error: this.options.errorText?.(error) ?? String(error) })
        }
      }
    })()
    this.inFlight = run
    await run
    this.inFlight = null
    if (this.pending) {
      this.pending = false
      if (this.snapshot.dirty && this.snapshot.conflict === null && this.snapshot.error === null) await this.saveNow()
    } else if (this.snapshot.dirty && this.snapshot.conflict === null && this.snapshot.error === null && this.timer === null) {
      this.schedule()
    }
  }

  // ───── 밖에서 바뀐 글 ─────
  /** 앱이 아는 문서 글이 바뀌었다(파일 감시 · 다른 창). 내가 쓴 글이 되돌아온 것이면 무시한다 */
  externalText(text: string): void {
    if (this.disposed || text === this.diskText || this.recent.includes(text)) return
    this.adoptOrConflict(text, null)
  }

  /** 디스크를 직접 읽어 밖에서 바뀌었는지 본다(창이 앞으로 올 때) */
  async checkDisk(): Promise<void> {
    if (this.disposed || this.inFlight !== null) return
    const disk = await this.options.io.read().catch(() => null)
    if (disk === null || disk.hash === this.hash) return
    if (disk.text === this.diskText) {
      this.hash = disk.hash
      return
    }
    this.adoptOrConflict(disk.text, disk.hash)
  }

  private adoptOrConflict(theirs: string, hash: string | null): void {
    if (!this.snapshot.dirty) {
      this.current = theirs
      this.diskText = theirs
      this.provider = null
      if (hash !== null) this.hash = hash
      this.patch({ revision: this.snapshot.revision + 1, conflict: null, error: null })
      // 해시를 모르면 다음 확인 때 맞춘다
      if (hash === null) void this.syncHash()
      return
    }
    this.cancelTimer()
    this.patch({ conflict: { theirs } })
    // 「덮어쓰기」가 한 번에 되고 「불러오기」 뒤 저장이 다시 충돌로 잡히지 않게 그쪽 글의 해시를 기억한다
    if (hash !== null) this.hash = hash
    else void this.syncHash()
  }

  private async syncHash(): Promise<void> {
    const disk = await this.options.io.read().catch(() => null)
    if (disk !== null) this.hash = disk.hash
  }

  /** 충돌: 그쪽 글을 받는다(내 고침은 버린다) */
  takeTheirs(): void {
    const conflict = this.snapshot.conflict
    if (conflict === null) return
    this.cancelTimer()
    this.current = conflict.theirs
    this.diskText = conflict.theirs
    this.provider = null
    this.patch({ conflict: null, dirty: false, error: null, revision: this.snapshot.revision + 1 })
  }

  /** 충돌: 내 글로 덮어쓴다(그쪽 글은 사라진다) */
  async keepMine(): Promise<void> {
    if (this.snapshot.conflict === null) return
    this.patch({ conflict: null })
    await this.saveNow()
  }

  /** 다른 편집 칸으로 넘어갈 때: 그 칸이 받은 글을 이 세션의 지금 글로 삼는다(고친 것으로 치지 않는다. 옛 칸은 이미 사라졌다) */
  adopt(text: string): void {
    if (this.disposed) return
    this.provider = () => text
    this.current = text
  }

  dispose(): void {
    this.disposed = true
    this.cancelTimer()
    this.listeners.clear()
  }
}
