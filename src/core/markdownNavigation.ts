/**
 * Markdown 읽기 화면의 자리를 뒤로·앞으로 기록에 잇는다.
 * 읽기 화면은 문서별로 지금 굴린 자리를 알려 주고, 문서 안·문서 사이로 건너뛰기 직전에 출발 자리를 알린다.
 */
export const MARKDOWN_JUMP_EVENT = 'iwae:markdown-jump'

export interface MarkdownJumpDetail {
  readonly path: string
  readonly top: number
}

const readers = new Map<string, () => number>()

export function registerMarkdownReader(path: string, top: () => number): () => void {
  readers.set(path, top)
  return () => { if (readers.get(path) === top) readers.delete(path) }
}

/** 그 문서를 읽기 화면으로 보고 있지 않으면 null */
export function markdownScrollTop(path: string): number | null {
  return readers.get(path)?.() ?? null
}

export function announceMarkdownJump(path: string, top: number): void {
  window.dispatchEvent(new CustomEvent<MarkdownJumpDetail>(MARKDOWN_JUMP_EVENT, { detail: { path, top } }))
}
