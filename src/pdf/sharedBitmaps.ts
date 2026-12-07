import { SharedRenderCancelled, startSharedPage, type SharedRenderHandle, type SharedTile } from '../bridge/sharedPage'

/**
 * 공유 메모리로 받은 쪽 그림(ImageBitmap) 캐시. 키는 같은 그림의 `iwae://page` 주소다.
 *
 * 화면의 캔버스는 그림을 그릴 때 자기 사본을 가지므로, 여기서 오래된 것을 닫아도 이미 그려진
 * 쪽은 그대로다. 이 캐시는 스크롤로 나갔다 들어온 쪽을 다시 그리지 않고 바로 붙이기 위한 것이다.
 */

/** 캐시 상한(바이트). 1780×2300 쪽 하나가 16MB 쯤이라 스무 장 남짓이다 */
const BUDGET_BYTES = 384 * 1024 * 1024

const cache = new Map<string, ImageBitmap>()
/** 취소된 요청의 결과. 실패(null)와 달리 부르는 쪽은 PNG 길로 돌리지 않고 그냥 버린다 */
export const SHARED_CANCELLED = 'cancelled' as const
export type SharedBitmapResult = ImageBitmap | null | typeof SHARED_CANCELLED

interface Inflight {
  readonly promise: Promise<SharedBitmapResult>
  readonly handle: SharedRenderHandle
  /** 이 그림을 기다리는 화면 수. 0 이 되면 아직 줄에 있는 그리기를 취소한다 */
  refs: number
}
const inflight = new Map<string, Inflight>()
let usedBytes = 0

const bytesOf = (bitmap: ImageBitmap) => bitmap.width * bitmap.height * 4

export function cachedBitmap(key: string): ImageBitmap | undefined {
  const bitmap = cache.get(key)
  if (bitmap === undefined) return undefined
  // 최근에 쓴 것을 뒤로(오래된 것부터 버린다)
  cache.delete(key)
  cache.set(key, bitmap)
  return bitmap
}

function remember(key: string, bitmap: ImageBitmap): void {
  const previous = cache.get(key)
  if (previous !== undefined) {
    usedBytes -= bytesOf(previous)
    cache.delete(key)
  }
  cache.set(key, bitmap)
  usedBytes += bytesOf(bitmap)
  while (usedBytes > BUDGET_BYTES && cache.size > 1) {
    const [oldestKey, oldest] = cache.entries().next().value as [string, ImageBitmap]
    cache.delete(oldestKey)
    usedBytes -= bytesOf(oldest)
    oldest.close()
  }
}

export interface SharedBitmapRequest {
  readonly key: string
  readonly docId: string
  readonly page: number
  readonly width: number
  readonly tile?: SharedTile
  /** 지금 보이지 않는 쪽의 미리 그리기(보이는 쪽보다 뒤로 밀린다) */
  readonly background?: boolean
}

export interface SharedBitmapLoad {
  readonly promise: Promise<SharedBitmapResult>
  /** 더는 필요 없다(화면에서 빠졌거나 다른 그림으로 바뀜). 마지막 기다리는 쪽이면 아직 줄에 있는 그리기를 취소한다 */
  release(): void
}

/**
 * 그림을 받는다(같은 키를 동시에 여러 번 부르면 한 번만 그린다). 공유 메모리를 쓸 수 없거나
 * 그리기에 실패하면 null — 부르는 쪽은 PNG `<img>` 로 돌아간다. 취소됐으면 SHARED_CANCELLED.
 */
export function acquireSharedBitmap(request: SharedBitmapRequest): SharedBitmapLoad {
  const hit = cachedBitmap(request.key)
  if (hit !== undefined) return { promise: Promise.resolve(hit), release: () => undefined }
  let entry = inflight.get(request.key)
  if (entry === undefined) {
    const handle = startSharedPage(request.docId, request.page, request.width, request.tile, { background: request.background })
    const created: Inflight = {
      handle,
      refs: 0,
      promise: handle.promise
        .then((bitmap): SharedBitmapResult => {
          if (bitmap !== null) remember(request.key, bitmap)
          return bitmap
        })
        .catch((err: unknown): SharedBitmapResult => (err instanceof SharedRenderCancelled ? SHARED_CANCELLED : null))
        .finally(() => {
          if (inflight.get(request.key) === created) inflight.delete(request.key)
        }),
    }
    inflight.set(request.key, created)
    entry = created
  }
  const mine = entry
  mine.refs += 1
  let released = false
  return {
    promise: mine.promise,
    release: () => {
      if (released) return
      released = true
      mine.refs -= 1
      // 이미 끝났거나 다른 화면이 기다리면 그대로 둔다
      if (mine.refs > 0 || inflight.get(request.key) !== mine) return
      inflight.delete(request.key)
      mine.handle.cancel()
    },
  }
}
