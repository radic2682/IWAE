/** 파일 → blob 주소 캐시. 바이트 합과 개수로 LRU 를 두고, 밀려난 주소는 revoke 한다 */

export interface BlobUrlLoaded {
  readonly url: string
  readonly bytes: number
}

interface Entry {
  readonly promise: Promise<string | null>
  readonly stamp: string
  /** 다 읽기 전에는 null — 밀어내지 않는다 */
  url: string | null
  bytes: number
  checkedAt: number
}

export interface BlobUrlCacheOptions {
  readonly maxBytes: number
  readonly maxEntries: number
  readonly revoke?: (url: string) => void
  /** 밀려난 주소를 바로 revoke 하지 않고 이만큼 미룬다(방금 받아 간 쪽이 쓸 틈) */
  readonly revokeDelayMs?: number
  /** 이 시간 안에 확인한 항목은 stamp 를 다시 보지 않는다 */
  readonly recheckMs?: number
  readonly now?: () => number
}

export class BlobUrlCache {
  private readonly entries = new Map<string, Entry>()
  private readonly running = new Map<string, Promise<string | null>>()
  private totalBytes = 0
  private readonly revokeUrl: (url: string) => void
  private readonly revokeDelay: number
  private readonly recheck: number
  private readonly now: () => number

  constructor(private readonly options: BlobUrlCacheOptions) {
    this.revokeUrl = options.revoke ?? ((url) => URL.revokeObjectURL(url))
    this.revokeDelay = options.revokeDelayMs ?? 0
    this.recheck = options.recheckMs ?? 0
    this.now = options.now ?? (() => Date.now())
  }

  get size(): number { return this.entries.size }
  get bytes(): number { return this.totalBytes }

  /** stamp(크기+수정 시각 따위)가 바뀌었으면 옛 주소를 버리고 다시 읽는다. 읽는 중인 일은 한 번만 한다 */
  get(key: string, probe: () => Promise<string | null>, load: () => Promise<BlobUrlLoaded | null>): Promise<string | null> {
    // 확인·읽기가 진행 중이면 같은 일을 또 하지 않고 그 결과를 쓴다
    const running = this.running.get(key)
    if (running !== undefined) return running
    const task = this.resolve(key, probe, load)
    this.running.set(key, task)
    const done = () => { if (this.running.get(key) === task) this.running.delete(key) }
    void task.then(done, done)
    return task
  }

  private async resolve(key: string, probe: () => Promise<string | null>, load: () => Promise<BlobUrlLoaded | null>): Promise<string | null> {
    const cached = this.entries.get(key)
    if (cached !== undefined) {
      if (this.now() - cached.checkedAt < this.recheck) return this.touch(key, cached)
      let stamp: string | null
      try { stamp = await probe() } catch { stamp = null }
      if (stamp === null) {
        this.drop(key)
        return null
      }
      const current = this.entries.get(key)
      if (current === cached && cached.stamp === stamp) {
        cached.checkedAt = this.now()
        return this.touch(key, cached)
      }
      // 기다리는 사이 다른 호출이 새로 읽기 시작했으면 그걸 쓴다
      if (current !== undefined && current !== cached) return this.touch(key, current)
      return this.start(key, stamp, load)
    }
    let stamp: string | null
    try { stamp = await probe() } catch { stamp = null }
    if (stamp === null) return null
    // probe 를 기다리는 사이 다른 호출이 채웠을 수 있다
    const raced = this.entries.get(key)
    if (raced !== undefined && raced.stamp === stamp) return this.touch(key, raced)
    return this.start(key, stamp, load)
  }

  clear(): void {
    for (const key of [...this.entries.keys()]) this.drop(key)
  }

  private touch(key: string, entry: Entry): Promise<string | null> {
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.promise
  }

  private start(key: string, stamp: string, load: () => Promise<BlobUrlLoaded | null>): Promise<string | null> {
    this.drop(key)
    const entry: Entry = { promise: Promise.resolve(null), stamp, url: null, bytes: 0, checkedAt: this.now() }
    const promise = (async () => {
      try {
        const loaded = await load()
        if (loaded === null) {
          if (this.entries.get(key) === entry) this.entries.delete(key)
          return null
        }
        if (this.entries.get(key) !== entry) {
          // 읽는 사이 밀려났거나 바뀌었다 — 이 주소는 아무도 쥐지 않는다
          this.retire(loaded.url)
          return loaded.url
        }
        entry.url = loaded.url
        entry.bytes = loaded.bytes
        this.totalBytes += loaded.bytes
        this.evict(key)
        return loaded.url
      } catch {
        if (this.entries.get(key) === entry) this.entries.delete(key)
        return null
      }
    })()
    ;(entry as { promise: Promise<string | null> }).promise = promise
    this.entries.set(key, entry)
    return promise
  }

  /** 가장 오래 안 쓴 것부터 버린다. 방금 넣은 항목과 읽는 중인 항목은 둔다 */
  private evict(keep: string): void {
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= this.options.maxEntries && this.totalBytes <= this.options.maxBytes) return
      if (key === keep || entry.url === null) continue
      this.drop(key)
    }
  }

  private drop(key: string): void {
    const entry = this.entries.get(key)
    if (entry === undefined) return
    this.entries.delete(key)
    this.totalBytes -= entry.bytes
    if (entry.url !== null) this.retire(entry.url)
  }

  private retire(url: string): void {
    if (this.revokeDelay <= 0) this.revokeUrl(url)
    else setTimeout(() => this.revokeUrl(url), this.revokeDelay)
  }
}

/** 큰 그림이 모이는 곳(읽기·편집·PDF 그림 상자 공용) */
export const IMAGE_CACHE_MAX_BYTES = 128 * 1024 * 1024
export const IMAGE_CACHE_MAX_ENTRIES = 64

/** 전체 설정으로 만든 캐시 */
export function createImageUrlCache(): BlobUrlCache {
  return new BlobUrlCache({ maxBytes: IMAGE_CACHE_MAX_BYTES, maxEntries: IMAGE_CACHE_MAX_ENTRIES, revokeDelayMs: 30_000, recheckMs: 1_000 })
}

/** stat 결과 → stamp */
export function fileStamp(info: { readonly size: number; readonly mtime?: Date | null }): string {
  return `${info.size}:${info.mtime?.getTime() ?? 0}`
}
