/**
 * 새로 만든 Markdown 은 열자마자 「편집」으로 열린다. 만든 쪽이 경로를 적어 두면 문서 칸이 그 탭을 처음 그릴 때 꺼내 쓴다.
 */
const pending = new Set<string>()

export function requestMarkdownEdit(path: string): void {
  pending.add(path)
}

export function hasMarkdownEditRequest(path: string): boolean {
  return pending.has(path)
}

/** 적어 둔 것이 있으면 지우고 true */
export function takeMarkdownEditRequest(path: string): boolean {
  return pending.delete(path)
}
