/**
 * 나중에 몰아 쓰는 저장(write-behind). 값은 바로 반영하고 파일 쓰기만 늦춰 마지막 값 하나로 합친다.
 * 늦춘 쓰기가 사라지지 않게: 만든 것은 모두 등록해 두었다가 창이 닫힐 때·Vault 를 바꿀 때·페이지가 사라질 때 한꺼번에 비운다(flushAllWriteBehind).
 */

export interface WriteBehindOptions {
  /** 마지막 push 뒤 이만큼 조용하면 쓴다 */
  readonly delayMs: number
  /** 첫 push 뒤 이 시간이 지나면 계속 push 가 와도 쓴다(끝없이 미뤄지지 않게) */
  readonly maxWaitMs: number
  /** push 가 이만큼 쌓이면 바로 쓴다 */
  readonly maxCount?: number
  /** 첫 push 는 기다리지 않고 바로 쓴다(그 뒤부터 늦춘다) */
  readonly leading?: boolean
  /** 쓰기 실패를 받는다. 없으면 flush 가 실패를 던진다 */
  readonly onError?: (cause: unknown) => void
}

export interface WriteBehind<T> {
  /** 최신 값을 맡긴다. 쓰기는 늦춰진다 */
  push(value: T): void
  /** 맡긴 값이 있으면 지금 쓰고, 쓰기가 끝나길 기다린다 */
  flush(): Promise<void>
  /** 아직 쓰지 않은 값을 버린다(다른 곳이 파일을 새로 쓸 때) */
  cancel(): void
  /** 등록을 풀고 맡긴 값을 마저 쓴다 */
  dispose(): Promise<void>
  readonly pending: boolean
}

const registry = new Set<{ flush(): Promise<void> }>()
let unloadHooked = false

function hookUnload(): void {
  if (unloadHooked || typeof window === 'undefined') return
  unloadHooked = true
  const flushQuietly = () => { void flushAllWriteBehind().catch(() => undefined) }
  window.addEventListener('pagehide', flushQuietly)
  window.addEventListener('beforeunload', flushQuietly)
}

/** 등록된 모든 늦춘 쓰기를 지금 쓴다. 하나라도 실패하면 모두 시도한 뒤 첫 실패를 던진다 */
export async function flushAllWriteBehind(): Promise<void> {
  const results = await Promise.allSettled([...registry].map((writer) => writer.flush()))
  const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
  if (failed !== undefined) throw failed.reason
}

export function createWriteBehind<T>(write: (value: T) => Promise<void> | void, options: WriteBehindOptions): WriteBehind<T> {
  let latest: T | undefined
  let has = false
  let count = 0
  let firstAt = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let leadingUsed = false
  let tail: Promise<void> = Promise.resolve()
  let busy = 0
  let failure: { cause: unknown } | null = null

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const fire = () => {
    clearTimer()
    if (!has) return
    const value = latest as T
    latest = undefined
    has = false
    count = 0
    firstAt = 0
    const run = async () => {
      try {
        await write(value)
      } catch (cause) {
        if (options.onError !== undefined) options.onError(cause)
        else failure = { cause }
      }
    }
    // 앞선 쓰기가 끝나지 않았으면 이어서 쓴다(같은 파일에 겹쳐 쓰지 않는다). 아니면 이 자리에서 바로 시작한다(순서 유지)
    const started = busy > 0 ? tail.then(run) : run()
    busy += 1
    tail = started.finally(() => { busy -= 1 })
  }

  const writer: WriteBehind<T> & { flush(): Promise<void> } = {
    push(value) {
      latest = value
      has = true
      count += 1
      const now = Date.now()
      if (options.leading === true && !leadingUsed) {
        leadingUsed = true
        fire()
        return
      }
      if (options.maxCount !== undefined && count >= options.maxCount) {
        fire()
        return
      }
      if (firstAt === 0) firstAt = now
      clearTimer()
      timer = setTimeout(fire, Math.max(0, Math.min(options.delayMs, options.maxWaitMs - (now - firstAt))))
    },
    async flush() {
      fire()
      await tail
      if (failure !== null) {
        const { cause } = failure
        failure = null
        throw cause
      }
    },
    cancel() {
      clearTimer()
      latest = undefined
      has = false
      count = 0
      firstAt = 0
    },
    async dispose() {
      registry.delete(writer)
      await writer.flush()
    },
    get pending() {
      return has
    },
  }
  registry.add(writer)
  hookUnload()
  return writer
}
