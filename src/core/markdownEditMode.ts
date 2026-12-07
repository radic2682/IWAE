/** Markdown 문서를 보는 방식. 읽기가 기본이고, 나머지 셋이 고치는 방식이다 */
export const MARKDOWN_EDIT_MODES = ['wysiwyg', 'source', 'split'] as const
export type MarkdownEditMode = typeof MARKDOWN_EDIT_MODES[number]
export type MarkdownViewMode = 'read' | MarkdownEditMode

export const DEFAULT_MARKDOWN_EDIT_MODE: MarkdownEditMode = 'wysiwyg'

export function isMarkdownEditMode(value: unknown): value is MarkdownEditMode {
  return typeof value === 'string' && (MARKDOWN_EDIT_MODES as readonly string[]).includes(value)
}

/** Ctrl+E: 읽는 중이면 마지막에 쓴 고치는 방식으로, 고치는 중이면 읽기로 */
export function toggledMarkdownMode(current: MarkdownViewMode, lastEdit: MarkdownEditMode): MarkdownViewMode {
  return current === 'read' ? lastEdit : 'read'
}

/** 고칠 수 있는 파일인가: Markdown(.md · .markdown)만. 텍스트 · HTML · XML 은 읽기 전용이다 */
export function isEditableMarkdownPath(path: string): boolean {
  return /\.(?:md|markdown)$/iu.test(path)
}
