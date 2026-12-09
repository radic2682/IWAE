import type { MarkdownViewMode } from './markdownEditMode'

/**
 * 이 Markdown 파일을 IWAE 에서 고쳐도 되는가. 허락은 파일의 안정 id 로 적지만,
 * 막 만든 파일은 색인에 오르기 전이라 경로로 먼저 적어 둘 수 있다.
 */
export function isMarkdownEditAllowed(allowed: ReadonlySet<string>, fileId: string, path: string): boolean {
  return allowed.has(fileId) || allowed.has(path)
}

/** 허락 안 된 파일은 어떤 방식을 부탁받아도 읽기. 허락된 파일만 부탁받은 방식(없으면 읽기)을 쓴다 */
export function effectiveMarkdownMode(requested: MarkdownViewMode | undefined, allowed: boolean): MarkdownViewMode {
  return allowed ? requested ?? 'read' : 'read'
}
