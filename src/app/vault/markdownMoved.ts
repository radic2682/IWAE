import type { PersistentMarkdownHighlight } from '../../core/markdownHighlight'
import type { PersistentPdfHighlight } from '../../pdf/persistentHighlight'

/**
 * Vault 안의 글 문서(Markdown·텍스트·HTML·XML)가 옮겨졌다는 알림. 형광펜·박스 메모·편집·책갈피처럼 파일 경로를
 * 열쇠로 적는 저장소들이 이것을 듣고 옛 경로를 새 경로로 바꾼다. 옮긴 창에서만 울린다(파일 저장이 다른 창에 퍼진다).
 */
export const MARKDOWN_MOVED_EVENT = 'iwae:markdown-moved'

export interface MarkdownMove {
  readonly from: string
  readonly to: string
}

export function announceMarkdownMoves(moves: readonly MarkdownMove[]): void {
  if (moves.length === 0) return
  window.dispatchEvent(new CustomEvent(MARKDOWN_MOVED_EVENT, { detail: { moves } }))
}

/** 파일 경로가 열쇠인 기록의 열쇠를 바꾼다. 바뀐 것이 없으면 같은 객체. 옮긴 자리에 남은 옛 기록은 옮겨 온 것으로 바꾼다 */
export function renameKeys<T>(record: Readonly<Record<string, T>>, moved: ReadonlyMap<string, string>): Readonly<Record<string, T>> {
  const keys = Object.keys(record).filter((key) => moved.has(key))
  if (keys.length === 0) return record
  const kept = Object.entries(record).filter(([key]) => !moved.has(key))
  return Object.fromEntries([...kept, ...keys.map((key) => [moved.get(key)!, record[key]!] as const)])
}

const POSITION_KEY = 'iwae:md-position:v1'

/** 읽던 자리도 새 경로로 옮긴다 */
export function moveReadingPositions(moved: ReadonlyMap<string, string>): void {
  try {
    const all = JSON.parse(window.localStorage.getItem(POSITION_KEY) ?? '{}') as Record<string, number>
    const next = renameKeys(all, moved)
    if (next !== all) window.localStorage.setItem(POSITION_KEY, JSON.stringify(next))
  } catch { /* 읽던 자리만 잊는다 */ }
}

/** 옮긴 글 문서의 Markdown 형광펜. sourceFileId 는 보통 안 바뀌는 id 지만, 색인에 없는 파일이면 경로 그대로다 */
export function moveMarkdownHighlight(item: PersistentMarkdownHighlight, moved: ReadonlyMap<string, string>): PersistentMarkdownHighlight {
  const path = moved.get(item.selection.path)
  const source = moved.get(item.sourceFileId)
  if (path === undefined && source === undefined) return item
  return {
    ...item,
    ...(path === undefined ? {} : { selection: { ...item.selection, path } }),
    ...(source === undefined ? {} : { sourceFileId: source, id: item.id.startsWith(`${item.sourceFileId}:`) ? source + item.id.slice(item.sourceFileId.length) : item.id }),
  }
}

/** 옮긴 문서의 쪽 표시(형광펜·박스 메모). 노트가 id 로 가리키므로 id 는 그대로 둔다 */
export function moveAnchoredHighlight(item: PersistentPdfHighlight, moved: ReadonlyMap<string, string>): PersistentPdfHighlight {
  const to = moved.get(item.anchor.docId)
  return to === undefined ? item : { ...item, anchor: { ...item.anchor, docId: to } }
}
