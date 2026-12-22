/**
 * 쓰고 있는 글쓰기 칸(메모 · 캔버스 글 상자)이 창을 닫기 · Vault 를 바꾸기 · 앱을 끝내기 전에
 * 지금까지 쓴 글을 먼저 내려 보내게 하는 자리. 칸이 포커스를 잃지 않고 사라지는 길(화면 전환, 칸 닫기)은 칸이 사라질 때 스스로 저장하고,
 * 창 전체가 닫히는 길은 flushCanvasSaves 가 이 자리를 먼저 부른다.
 */
type EditorFlusher = () => void | Promise<void>
const flushers = new Set<EditorFlusher>()

/** 저장이 끝나지 않아도 닫기가 여기서 더 기다리지 않는다(남은 것은 저장 쪽이 실패로 알린다) */
export const EDITOR_FLUSH_TIMEOUT_MS = 8_000

/** promise 가 끝나거나 ms 가 지나면 돌아온다. 실패해도 던지지 않는다 */
export async function settleWithin(promise: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    promise.then(() => undefined, () => undefined),
    new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) }),
  ])
  clearTimeout(timer)
}

/** 쓰는 칸이 마운트되어 있는 동안 등록한다. 돌려주는 함수로 뺀다 */
export function registerEditorFlusher(flush: EditorFlusher): () => void {
  flushers.add(flush)
  return () => {
    flushers.delete(flush)
  }
}

/** 쓰고 있는 칸들의 글을 내려 보내고, 저장을 돌려준 칸은 끝날 때까지 기다린다. 그 글이 저장 대기열에 오르도록 한 틱 기다린다. 쓰던 칸이 없으면 바로 돌아온다 */
export async function flushEditors(): Promise<void> {
  if (flushers.size === 0) return
  const pending: Promise<void>[] = []
  for (const flush of [...flushers]) {
    try {
      const result = flush()
      if (result instanceof Promise) pending.push(result)
    } catch { /* 한 칸이 실패해도 나머지는 내려 보낸다 */ }
  }
  if (pending.length > 0) await settleWithin(Promise.allSettled(pending), EDITOR_FLUSH_TIMEOUT_MS)
  await new Promise<void>((resolve) => { window.setTimeout(resolve, 0) })
}
