import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import { t } from '../../../i18n'

/**
 * 슬래시 메뉴: 빈 블록의 맨 앞(또는 빈칸 뒤)에서 `/` 를 치면 블록 종류를 고르는 작은 목록이 뜬다.
 * 여기는 화면 없는 부분(어디서 열리는지 · 항목 · 거르기 · 적용)이다.
 */

/** 블록 「+」 단추가 친 `/` 의 트랜잭션 표시. Esc 로 메뉴를 닫으면 그 `/` 를 거둔다 */
export const PLUS_SLASH_META = 'iwae-md-plus-slash'

export interface PlusSlash {
  /** 그 `/` 의 위치 */
  readonly from: number
  /** 「+」 가 문단까지 새로 넣었는가 */
  readonly added: boolean
}

export interface SlashQuery {
  /** `/` 의 위치(지울 범위의 시작) */
  readonly from: number
  /** 커서 위치(지울 범위의 끝) */
  readonly to: number
  /** `/` 뒤에 친 글 */
  readonly query: string
}

/** 커서 앞 글이 `/글` 로 끝나고 그 앞이 줄머리나 빈칸이면 그 범위. 코드 · 제목 · 표 칸 안에서는 열지 않는다 */
export function slashQueryAt(state: EditorState): SlashQuery | null {
  const { selection } = state
  if (!selection.empty) return null
  const { $from } = selection
  const parent = $from.parent
  if (parent.type.name !== 'paragraph') return null
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name
    if (name === 'tableCell' || name === 'tableHeader') return null
  }
  const before = parent.textBetween(0, $from.parentOffset, undefined, '￼')
  const match = /(?:^|\s)\/([^\s/]*)$/u.exec(before)
  if (match === null) return null
  const query = match[1] ?? ''
  return { from: $from.pos - query.length - 1, to: $from.pos, query }
}

export type SlashId = 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'task' | 'quote' | 'code' | 'table' | 'image' | 'rule'

export interface SlashItem {
  readonly id: SlashId
  /** 화면에 보이는 이름(한국어 원문 — 그릴 때 t() 로 옮긴다) */
  readonly label: string
  /** 걸러 낼 때 보는 말(영어 · 한국어 별칭) */
  readonly keywords: readonly string[]
}

export const SLASH_ITEMS: readonly SlashItem[] = [
  { id: 'paragraph', label: '본문', keywords: ['paragraph', 'text', 'p', '문단', '글'] },
  { id: 'h1', label: '제목 1', keywords: ['h1', 'heading', 'title', '제목'] },
  { id: 'h2', label: '제목 2', keywords: ['h2', 'heading', '제목'] },
  { id: 'h3', label: '제목 3', keywords: ['h3', 'heading', '제목'] },
  { id: 'bullet', label: '글머리 목록', keywords: ['bullet', 'list', 'ul', '목록', '리스트'] },
  { id: 'number', label: '번호 목록', keywords: ['number', 'numbered', 'ordered', 'ol', '목록', '리스트'] },
  { id: 'task', label: '할 일', keywords: ['todo', 'task', 'check', 'checkbox', '체크'] },
  { id: 'quote', label: '인용', keywords: ['quote', 'blockquote', '인용구'] },
  { id: 'code', label: '코드 블록', keywords: ['code', 'codeblock', 'fence', '코드'] },
  { id: 'table', label: '표', keywords: ['table', 'grid', '테이블'] },
  { id: 'image', label: '그림', keywords: ['image', 'img', 'picture', 'photo', '이미지', '사진'] },
  { id: 'rule', label: '구분선', keywords: ['hr', 'rule', 'divider', 'line', 'separator', '줄'] },
]

/** 친 글로 항목을 거른다(이름 · 별칭이 그 글로 시작하거나 그 글을 품으면). 시작하는 것이 앞선다 */
export function filterSlashItems(query: string): readonly SlashItem[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return SLASH_ITEMS
  const rank = (item: SlashItem): number => {
    const names = [t(item.label).toLowerCase(), item.label.toLowerCase(), ...item.keywords.map((word) => word.toLowerCase())]
    if (names.some((name) => name.startsWith(needle))) return 0
    if (names.some((name) => name.includes(needle))) return 1
    return 2
  }
  return SLASH_ITEMS.filter((item) => rank(item) < 2).sort((a, b) => rank(a) - rank(b))
}

/** `/글` 을 지우고 고른 블록으로 바꾼다. 그림은 파일 고르기를 열고(onPickImage), 나머지는 그 자리에서 바뀐다 */
export function applySlashItem(editor: Editor, item: SlashItem, range: { readonly from: number; readonly to: number }, onPickImage: () => void): void {
  const chain = editor.chain().focus().deleteRange(range)
  switch (item.id) {
    case 'paragraph': chain.clearNodes().run(); return
    case 'h1': chain.setHeading({ level: 1 }).run(); return
    case 'h2': chain.setHeading({ level: 2 }).run(); return
    case 'h3': chain.setHeading({ level: 3 }).run(); return
    case 'bullet': chain.toggleBulletList().run(); return
    case 'number': chain.toggleOrderedList().run(); return
    case 'task': chain.toggleTaskList().run(); return
    case 'quote': chain.toggleBlockquote().run(); return
    case 'code': chain.setCodeBlock().run(); return
    case 'table': chain.insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(); return
    case 'rule': chain.setHorizontalRule().run(); return
    case 'image': chain.run(); onPickImage(); return
  }
}
