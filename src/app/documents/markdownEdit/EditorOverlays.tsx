import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { getMarkRange, type Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Transaction } from '@tiptap/pm/state'
import {
  ArrowSquareOut, CaretDown, Code, CodeBlock, Image as ImageIcon, Link as LinkIcon, LinkBreak, ListBullets, ListChecks, ListNumbers, Minus, PencilSimple, Plus, Quotes,
  Table as TableIcon, TextB, TextHOne, TextHThree, TextHTwo, TextItalic, TextStrikethrough, TextT, Trash,
} from '@phosphor-icons/react'
import { t } from '../../../i18n'
import { isOutside, useFloat, type Box } from './floating'
import { externalUrlOf, openMarkdownLink } from './linkOpen'
import { applySlashItem, filterSlashItems, PLUS_SLASH_META, slashQueryAt, type PlusSlash, type SlashId, type SlashItem } from './slash'

/**
 * 편집 칸 위에 뜨는 것들: 슬래시 메뉴 · 고른 글 위의 서식 줄 · 링크 안내 · 표 도구줄.
 * 모두 편집기의 글 · 커서가 바뀔 때마다 지금 상태를 다시 읽어 그린다(편집기가 진실). 칸(host) 밖으로 나가거나 편집기가 초점을 잃으면 닫힌다.
 * 단추를 눌러도 편집기의 초점 · 고른 글이 그대로이도록 mousedown 을 막는다.
 */

/** 편집기의 keydown 이 먼저 물어보는 길: true 를 돌려주면 그 키는 여기서 먹었다 */
export type OverlayKeyHandler = (event: KeyboardEvent) => boolean

export interface EditorOverlaysProps {
  readonly editor: Editor
  readonly hostRef: RefObject<HTMLElement | null>
  readonly path: string
  readonly keys: MutableRefObject<OverlayKeyHandler | null>
  /** 서식 줄의 링크 입력줄을 연다 */
  readonly onLinkEdit: () => void
  /** 그림 파일 고르기를 연다 */
  readonly onPickImage: () => void
}

const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault()

/** 문서 위치의 화면 좌표(없으면 null: 그릴 수 없는 환경) */
function coordsBox(editor: Editor, pos: number): Box | null {
  try {
    const rect = editor.view.coordsAtPos(pos)
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
  } catch {
    return null
  }
}

function rangeBox(editor: Editor, from: number, to: number): Box | null {
  const a = coordsBox(editor, from)
  const b = coordsBox(editor, to)
  if (a === null || b === null) return null
  const sameLine = Math.abs(a.top - b.top) < 4
  return sameLine
    ? { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) }
    : { left: a.left, right: a.left + 1, top: a.top, bottom: b.bottom }
}

function blockLabel(editor: Editor): string {
  for (let level = 1; level <= 6; level += 1) if (editor.isActive('heading', { level })) return t('제목 {level}', { level: String(level) })
  if (editor.isActive('taskList')) return t('할 일')
  if (editor.isActive('bulletList')) return t('글머리 목록')
  if (editor.isActive('orderedList')) return t('번호 목록')
  if (editor.isActive('blockquote')) return t('인용')
  return t('본문')
}

const SLASH_ICONS: Readonly<Record<SlashId, ReactNode>> = {
  paragraph: <TextT size={16} aria-hidden="true" />,
  h1: <TextHOne size={16} aria-hidden="true" />,
  h2: <TextHTwo size={16} aria-hidden="true" />,
  h3: <TextHThree size={16} aria-hidden="true" />,
  bullet: <ListBullets size={16} aria-hidden="true" />,
  number: <ListNumbers size={16} aria-hidden="true" />,
  task: <ListChecks size={16} aria-hidden="true" />,
  quote: <Quotes size={16} aria-hidden="true" />,
  code: <CodeBlock size={16} aria-hidden="true" />,
  table: <TableIcon size={16} aria-hidden="true" />,
  image: <ImageIcon size={16} aria-hidden="true" />,
  rule: <Minus size={16} aria-hidden="true" />,
}

function SlashPopup({ anchor, hostRef, items, active, onPick, onHover }: {
  readonly anchor: Box
  readonly hostRef: RefObject<HTMLElement | null>
  readonly items: readonly SlashItem[]
  readonly active: number
  readonly onPick: (item: SlashItem) => void
  readonly onHover: (index: number) => void
}) {
  const float = useFloat(anchor, hostRef, { prefer: 'below', align: 'start', gap: 6 })
  const listRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  return (
    <div ref={float.ref} className="md-float md-slash" style={float.style} data-placement={float.placement} onMouseDown={keepFocus}>
      <div ref={listRef} className="md-slash-list" role="listbox" aria-label={t('블록 넣기')}>
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="option"
            id={`md-slash-${item.id}`}
            aria-selected={index === active}
            className="md-slash-item"
            onMouseEnter={() => onHover(index)}
            onClick={() => onPick(item)}
          >
            <span className="md-slash-icon">{SLASH_ICONS[item.id]}</span>
            <span className="md-slash-label">{t(item.label)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function FloatButton({ label, active = false, danger = false, onPress, children, wide = false }: {
  readonly label: string
  readonly active?: boolean
  readonly danger?: boolean
  readonly wide?: boolean
  readonly onPress: () => void
  readonly children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`md-float-btn${active ? ' md-float-btn-on' : ''}${danger ? ' md-float-btn-danger' : ''}${wide ? ' md-float-btn-wide' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active ? true : undefined}
      onMouseDown={keepFocus}
      onClick={onPress}
    >
      {children}
    </button>
  )
}

const BLOCK_CHOICES: readonly { readonly key: string; readonly label: string; readonly run: (editor: Editor) => void }[] = [
  { key: 'paragraph', label: '본문', run: (editor) => { editor.chain().focus().clearNodes().run() } },
  { key: 'h1', label: '제목 1', run: (editor) => { editor.chain().focus().setHeading({ level: 1 }).run() } },
  { key: 'h2', label: '제목 2', run: (editor) => { editor.chain().focus().setHeading({ level: 2 }).run() } },
  { key: 'h3', label: '제목 3', run: (editor) => { editor.chain().focus().setHeading({ level: 3 }).run() } },
  { key: 'bullet', label: '글머리 목록', run: (editor) => { editor.chain().focus().toggleBulletList().run() } },
  { key: 'number', label: '번호 목록', run: (editor) => { editor.chain().focus().toggleOrderedList().run() } },
  { key: 'task', label: '할 일', run: (editor) => { editor.chain().focus().toggleTaskList().run() } },
  { key: 'quote', label: '인용', run: (editor) => { editor.chain().focus().toggleBlockquote().run() } },
  { key: 'code', label: '코드 블록', run: (editor) => { editor.chain().focus().toggleCodeBlock().run() } },
]

function BubbleBar({ editor, anchor, hostRef, onLinkEdit }: { readonly editor: Editor; readonly anchor: Box; readonly hostRef: RefObject<HTMLElement | null>; readonly onLinkEdit: () => void }) {
  const float = useFloat(anchor, hostRef, { prefer: 'above', align: 'center', gap: 8 })
  const [menu, setMenu] = useState(false)
  const run = (command: () => void) => () => { command(); setMenu(false) }
  return (
    <div ref={float.ref} className="md-float md-bubble" style={float.style} data-placement={float.placement} role="toolbar" aria-label={t('글자 서식')} onMouseDown={keepFocus}>
      <div className="md-bubble-row">
        <button type="button" className="md-float-btn md-float-btn-wide md-bubble-block" aria-haspopup="menu" aria-expanded={menu} title={t('블록 종류')} onMouseDown={keepFocus} onClick={() => setMenu((open) => !open)}>
          <span>{blockLabel(editor)}</span>
          <CaretDown size={11} weight="bold" aria-hidden="true" />
        </button>
        <span className="md-float-sep" aria-hidden="true" />
        <FloatButton label={`${t('굵게')} (Ctrl+B)`} active={editor.isActive('bold')} onPress={run(() => { editor.chain().focus().toggleBold().run() })}><TextB size={16} aria-hidden="true" /></FloatButton>
        <FloatButton label={`${t('기울임')} (Ctrl+I)`} active={editor.isActive('italic')} onPress={run(() => { editor.chain().focus().toggleItalic().run() })}><TextItalic size={16} aria-hidden="true" /></FloatButton>
        <FloatButton label={`${t('취소선')} (Ctrl+Shift+S)`} active={editor.isActive('strike')} onPress={run(() => { editor.chain().focus().toggleStrike().run() })}><TextStrikethrough size={16} aria-hidden="true" /></FloatButton>
        <FloatButton label={`${t('코드')} (Ctrl+Shift+E)`} active={editor.isActive('code')} onPress={run(() => { editor.chain().focus().toggleCode().run() })}><Code size={16} aria-hidden="true" /></FloatButton>
        <span className="md-float-sep" aria-hidden="true" />
        <FloatButton label={`${t('링크')} (Ctrl+K)`} active={editor.isActive('link')} onPress={run(onLinkEdit)}><LinkIcon size={16} aria-hidden="true" /></FloatButton>
      </div>
      {menu ? (
        <div className="md-bubble-menu" role="menu" aria-label={t('블록 종류')}>
          {BLOCK_CHOICES.map((choice) => (
            <button key={choice.key} type="button" role="menuitem" className="md-bubble-menu-item" onMouseDown={keepFocus} onClick={run(() => choice.run(editor))}>{t(choice.label)}</button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

const shortHref = (href: string): string => (href.length > 44 ? `${href.slice(0, 41)}…` : href)

function LinkPopup({ editor, anchor, hostRef, href, path, onLinkEdit }: {
  readonly editor: Editor
  readonly anchor: Box
  readonly hostRef: RefObject<HTMLElement | null>
  readonly href: string
  readonly path: string
  readonly onLinkEdit: () => void
}) {
  const float = useFloat(anchor, hostRef, { prefer: 'below', align: 'start', gap: 6 })
  const openable = externalUrlOf(href, path) !== null
  return (
    <div ref={float.ref} className="md-float md-link-pop" style={float.style} data-placement={float.placement} role="group" aria-label={t('링크')} onMouseDown={keepFocus}>
      <span className="md-link-pop-url" title={href}>{shortHref(href)}</span>
      {openable ? <FloatButton wide label={t('열기')} onPress={() => { openMarkdownLink(href, path) }}><ArrowSquareOut size={14} aria-hidden="true" /><span>{t('열기')}</span></FloatButton> : null}
      <FloatButton wide label={t('고치기')} onPress={onLinkEdit}><PencilSimple size={14} aria-hidden="true" /><span>{t('고치기')}</span></FloatButton>
      <FloatButton wide label={t('링크 떼기')} onPress={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run() }}><LinkBreak size={14} aria-hidden="true" /><span>{t('링크 떼기')}</span></FloatButton>
    </div>
  )
}

type TableAction = 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn' | 'deleteTable'

const TABLE_ACTIONS: readonly { readonly key: TableAction; readonly short: string; readonly label: string; readonly danger?: boolean; readonly insert?: boolean }[] = [
  { key: 'addRowBefore', short: '줄 위', label: '위에 줄 넣기', insert: true },
  { key: 'addRowAfter', short: '줄 아래', label: '아래에 줄 넣기', insert: true },
  { key: 'addColumnBefore', short: '칸 왼쪽', label: '왼쪽에 칸 넣기', insert: true },
  { key: 'addColumnAfter', short: '칸 오른쪽', label: '오른쪽에 칸 넣기', insert: true },
  { key: 'deleteRow', short: '줄 지우기', label: '줄 지우기', danger: true },
  { key: 'deleteColumn', short: '칸 지우기', label: '칸 지우기', danger: true },
  { key: 'deleteTable', short: '표 지우기', label: '표 지우기', danger: true },
]

function TablePopup({ editor, anchor, hostRef }: { readonly editor: Editor; readonly anchor: Box; readonly hostRef: RefObject<HTMLElement | null> }) {
  const float = useFloat(anchor, hostRef, { prefer: 'above', align: 'start', gap: 6 })
  return (
    <div ref={float.ref} className="md-float md-table-bar" style={float.style} data-placement={float.placement} role="toolbar" aria-label={t('표 고치기')} onMouseDown={keepFocus}>
      {TABLE_ACTIONS.map((action, index) => (
        <span key={action.key} className="md-table-bar-item">
          {index === 4 ? <span className="md-float-sep" aria-hidden="true" /> : null}
          <FloatButton wide danger={action.danger === true} label={t(action.label)} onPress={() => { editor.chain().focus()[action.key]().run() }}>
            {action.insert === true ? <Plus size={12} weight="bold" aria-hidden="true" /> : action.key === 'deleteTable' ? <Trash size={13} aria-hidden="true" /> : null}
            <span>{t(action.short)}</span>
          </FloatButton>
        </span>
      ))}
    </div>
  )
}

/** 커서가 놓인 표의 화면 네모(없으면 null) */
function tableBox(editor: Editor): Box | null {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== 'table') continue
    const dom = editor.view.nodeDOM($from.before(depth))
    if (!(dom instanceof HTMLElement)) return null
    const rect = dom.getBoundingClientRect()
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
  }
  return null
}

/** 커서가 놓인 링크의 범위와 주소 */
function linkAt(editor: Editor): { readonly from: number; readonly to: number; readonly href: string } | null {
  const type = editor.schema.marks.link
  if (type === undefined || !editor.state.selection.empty) return null
  const range = getMarkRange(editor.state.selection.$from, type)
  if (range === undefined) return null
  const href = String(editor.getAttributes('link').href ?? '')
  return { from: range.from, to: range.to, href }
}

export function EditorOverlays({ editor, hostRef, path, keys, onLinkEdit, onPickImage }: EditorOverlaysProps) {
  const [, setTick] = useState(0)
  const bump = useCallback(() => setTick((value) => value + 1), [])
  const [pointerDown, setPointerDown] = useState(false)
  const [active, setActive] = useState(0)
  const dismissed = useRef<{ slash: number | null; bubble: string | null; link: string | null }>({ slash: null, bubble: null, link: null })

  // 「+」 가 친 / 의 자리(손으로 친 / 와 가른다)
  const plusSlash = useRef<PlusSlash | null>(null)
  useEffect(() => {
    const follow = ({ transaction }: { transaction: Transaction }) => {
      const typed = transaction.getMeta(PLUS_SLASH_META) as PlusSlash | undefined
      if (typed !== undefined) { plusSlash.current = typed; return }
      const current = plusSlash.current
      if (current === null || !transaction.docChanged) return
      const moved = transaction.mapping.mapResult(current.from, 1)
      plusSlash.current = moved.deletedAfter ? null : { ...current, from: moved.pos }
    }
    editor.on('transaction', follow)
    return () => { editor.off('transaction', follow) }
  }, [editor])

  useEffect(() => {
    editor.on('transaction', bump)
    editor.on('focus', bump)
    editor.on('blur', bump)
    const host = hostRef.current
    const down = (event: PointerEvent) => {
      if (event.button === 0 && host?.contains(event.target as Node) === true) setPointerDown(true)
    }
    const up = () => { setPointerDown(false) }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('dragend', up, true)
    window.addEventListener('resize', bump)
    host?.addEventListener('scroll', bump, true)
    return () => {
      editor.off('transaction', bump)
      editor.off('focus', bump)
      editor.off('blur', bump)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('dragend', up, true)
      window.removeEventListener('resize', bump)
      host?.removeEventListener('scroll', bump, true)
    }
  }, [editor, hostRef, bump])

  const focused = editor.isFocused
  const { state } = editor
  const bounds = hostRef.current?.getBoundingClientRect() ?? null
  const visible = (box: Box | null): box is Box => box !== null && bounds !== null && !isOutside(box, bounds)

  // 슬래시
  const slash = focused ? slashQueryAt(state) : null
  if (slash === null) dismissed.current.slash = null
  const slashItems = useMemo(() => (slash === null ? [] : filterSlashItems(slash.query)), [slash?.query, slash === null])
  const slashAnchor = slash !== null && slashItems.length > 0 && dismissed.current.slash !== slash.from ? coordsBox(editor, slash.to) : null
  const slashOpen = visible(slashAnchor)
  useEffect(() => { setActive(0) }, [slash?.query, slash?.from])
  const activeIndex = Math.min(active, Math.max(slashItems.length - 1, 0))

  // 고른 글 위의 서식 줄
  const { selection } = state
  const selectionKey = `${selection.from}:${selection.to}`
  const textSelected = focused && !pointerDown && !selection.empty && selection instanceof TextSelection && !selection.$from.parent.type.spec.code && !selection.$to.parent.type.spec.code && state.doc.textBetween(selection.from, selection.to).trim() !== ''
  const bubbleAnchor = textSelected && dismissed.current.bubble !== selectionKey ? rangeBox(editor, selection.from, selection.to) : null
  const bubbleOpen = visible(bubbleAnchor)

  // 링크 안내(커서가 링크 안에 있을 때)
  const link = focused && !pointerDown && !editor.isActive('codeBlock') ? linkAt(editor) : null
  const linkKey = link === null ? '' : `${link.from}:${link.to}:${link.href}`
  const linkAnchor = link !== null && dismissed.current.link !== linkKey ? rangeBox(editor, link.from, link.to) : null
  const linkOpen = visible(linkAnchor) && !bubbleOpen

  // 표 도구줄
  const tableAnchor = focused && !pointerDown && !slashOpen && !bubbleOpen && editor.isActive('table') ? tableBox(editor) : null
  const tableOpen = visible(tableAnchor)

  // 편집기가 먼저 묻는 키: 슬래시 메뉴 조작 · Esc 로 닫기
  keys.current = (event) => {
    if (event.isComposing) return false
    if (slashOpen && slash !== null) {
      if (event.key === 'ArrowDown') { setActive((activeIndex + 1) % slashItems.length); return true }
      if (event.key === 'ArrowUp') { setActive((activeIndex - 1 + slashItems.length) % slashItems.length); return true }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
        const item = slashItems[activeIndex]
        if (item !== undefined) applySlashItem(editor, item, slash, onPickImage)
        return true
      }
      if (event.key === 'Escape') {
        dismissed.current.slash = slash.from
        const typed = plusSlash.current
        if (typed?.from === slash.from) {
          // 「+」 가 친 것은 거둔다. 새로 넣은 문단이 비게 되면 문단째
          const $from = editor.state.doc.resolve(slash.from)
          const whole = typed.added && $from.parent.textContent === '/'
          editor.commands.deleteRange(whole ? { from: $from.before(), to: $from.after() } : { from: slash.from, to: slash.from + 1 })
        }
        bump()
        return true
      }
      return false
    }
    if (event.key === 'Escape') {
      if (bubbleOpen) { dismissed.current.bubble = selectionKey; bump(); return true }
      if (linkOpen) { dismissed.current.link = linkKey; bump(); return true }
    }
    return false
  }
  useEffect(() => () => { keys.current = null }, [keys])

  if (!slashOpen && !bubbleOpen && !linkOpen && !tableOpen) return null
  return createPortal(
    <>
      {slashOpen && slashAnchor !== null ? (
        <SlashPopup
          anchor={slashAnchor}
          hostRef={hostRef}
          items={slashItems}
          active={activeIndex}
          onHover={setActive}
          onPick={(item) => { if (slash !== null) applySlashItem(editor, item, slash, onPickImage) }}
        />
      ) : null}
      {bubbleOpen && bubbleAnchor !== null ? <BubbleBar key="bubble" editor={editor} anchor={bubbleAnchor} hostRef={hostRef} onLinkEdit={onLinkEdit} /> : null}
      {linkOpen && linkAnchor !== null && link !== null ? <LinkPopup key="link" editor={editor} anchor={linkAnchor} hostRef={hostRef} href={link.href} path={path} onLinkEdit={onLinkEdit} /> : null}
      {tableOpen && tableAnchor !== null ? <TablePopup key="table" editor={editor} anchor={tableAnchor} hostRef={hostRef} /> : null}
    </>,
    document.body,
  )
}
