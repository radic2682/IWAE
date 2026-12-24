import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Table } from '@phosphor-icons/react'
import { createPortal } from 'react-dom'
import { restoreInlineStyles } from '../app/runtimeStyle'
import { registerEditorFlusher } from '../app/editorFlush'
import { announceAction } from '../app/actionFeedback'
import { isOpenableUrl, requestExternalLink } from '../bridge/external'
import { useHasTopBarSlot } from '../app/topBarToolbar'
import { hasMemoFormatting, literalHtmlIfNeeded, memoDisplayHtml, plainMemoTextToHtml, sanitizeMemoHtml, togglePlainCheck } from './memoRichText'
import { addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, insertTable, moveTableCell, redoTableEdit, tableCellAt, undoTableEdit } from './memoTableEditing'
import {
  applyBlockMarkdown, applyInlineMarkdown, checkItemAt, checkItemIndex, currentBlockKind, formatCommand, handleMemoBackspace, handleMemoEnter, handleMemoTab,
  insideCodeBlock, looksLikeMarkdown, memoPlainText, setBlockKind, toggleCheckItem, toggleChecklist, toggleInlineCode, type MemoBlockKind,
} from './memoEditing'
import { t } from '../i18n'
import { imeKey } from '../ui/ime'
import { letterKeyOf } from '../core/letterKey'
import { resolveAppShortcut } from '../core/keyboardShortcuts'
import { getShortcutDef } from '../core/shortcutRegistry'
import { FormatBar, FormatMenuButton, type FormatSwatch } from '../ui/format/FormatBar'

/** 메모 내용: 글(검색·MCP 용)과 서식 HTML(꾸밈이 없으면 빈 문자열) */
export interface MemoContent {
  readonly text: string
  readonly html: string
}

/** 노트 메모의 글자색 · 글자 배경색(execCommand 가 style 로 남긴다) */
const TEXT_COLORS: readonly FormatSwatch[] = [
  { name: '검정', value: '#1f2328' }, { name: '빨강', value: '#cf222e' }, { name: '주황', value: '#bc4c00' },
  { name: '초록', value: '#1a7f37' }, { name: '파랑', value: '#0969da' }, { name: '보라', value: '#8250df' },
]
const BACK_COLORS: readonly FormatSwatch[] = [
  { name: '노랑', value: '#fff1a8' }, { name: '초록', value: '#d3f5dc' }, { name: '파랑', value: '#dbeafe' },
  { name: '분홍', value: '#fde2ef' }, { name: '없음', value: 'transparent' },
]

function run(command: string, value?: string) {
  formatCommand(command, value)
}

/** execCommand 상태(굵게 · 목록 …). 고른 글이 없거나 브라우저가 모르면 false */
function commandState(command: string): boolean {
  try {
    return typeof document.queryCommandState === 'function' && document.queryCommandState(command)
  } catch {
    return false
  }
}

/** 지금 쓰고 있는 글쓰기 칸(서식 도구는 칸 밖, 노트 바 맨 위에 있을 수 있다) */
function activeMemoEditor(): HTMLElement | null {
  const node = window.getSelection()?.anchorNode ?? null
  const element = node instanceof Element ? node : node?.parentElement ?? null
  const editor = element?.closest('.pdf-memo-editor')
  return editor instanceof HTMLElement ? editor : null
}

/** 커서가 editor 안에서 selector 에 드는 요소 안에 있는가(인라인 코드 · 할 일 목록의 눌림 표시) */
function caretInside(editor: HTMLElement, selector: string): boolean {
  const node = window.getSelection()?.anchorNode ?? null
  const element = node instanceof Element ? node : node?.parentElement ?? null
  const hit = element?.closest(selector)
  return hit != null && editor.contains(hit)
}

/** 문단 모양 고르개: 값, 이름, 단축 안내(Markdown 처럼 쓰는 법). 「구분선」은 모양이 아니라 한 번 넣는 것 */
const BLOCK_KINDS: readonly (readonly [MemoBlockKind | 'hr', string, string])[] = [
  ['p', '본문', 'Ctrl+Alt+0'],
  ['h2', '제목 1', '# 띄어쓰기'],
  ['h3', '제목 2', '## 띄어쓰기'],
  ['h4', '제목 3', '### 띄어쓰기'],
  ['blockquote', '인용', '> 띄어쓰기'],
  ['pre', '코드 블록', '``` Enter'],
  ['hr', '구분선', '--- Enter'],
]

/** 노트 서식 줄의 눌림 상태: 커서를 옮길 때마다 다시 본다 */
interface MemoFormatState {
  readonly block: MemoBlockKind
  readonly inTable: boolean
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  readonly code: boolean
  readonly bullet: boolean
  readonly number: boolean
  readonly check: boolean
}
const IDLE_STATE: MemoFormatState = { block: 'p', inTable: false, bold: false, italic: false, underline: false, strike: false, code: false, bullet: false, number: false, check: false }

function readMemoFormatState(editor: HTMLElement): MemoFormatState {
  return {
    block: currentBlockKind(editor),
    inTable: tableCellAt(editor) !== null,
    bold: commandState('bold'),
    italic: commandState('italic'),
    underline: commandState('underline'),
    strike: commandState('strikeThrough'),
    code: caretInside(editor, 'code'),
    bullet: commandState('insertUnorderedList') && !caretInside(editor, 'ul[data-type="check"]'),
    number: commandState('insertOrderedList'),
    check: caretInside(editor, 'ul[data-type="check"]'),
  }
}

/**
 * 서식 도구를 붙일 자리. 노트 바는 맨 위에 한 줄(늘 같은 자리)을 두고, 쓰는 중인 칸의 서식 단추를 그리로 보낸다.
 * 없으면(메모만 보기 등) 지금처럼 칸마다 위에 붙는다.
 */
export const MemoFormatSlotContext = createContext<HTMLElement | null>(null)

/**
 * 노트 메모의 서식 줄: 공용 서식 줄(FormatBar)에 문단 모양 · 글자 모양 · 목록(+ 표) · 색 · 서식 지우기를 넘긴다(정렬 · 글자 크기는 없다).
 * 명령은 지금 쓰는 칸(.pdf-memo-editor)에 execCommand 로 건다. disabled 면 쓰는 칸이 없을 때 맨 위 자리에 보이는 꺼진 도구.
 */
export function MemoFormatBar({ onCommand, disabled = false }: { readonly onCommand: () => void; readonly disabled?: boolean }) {
  const [state, setState] = useState<MemoFormatState>(IDLE_STATE)
  // 커서를 옮길 때마다 지금 문단 모양 · 눌린 서식을 보인다
  const refresh = () => {
    const editor = activeMemoEditor()
    if (editor !== null) setState(readMemoFormatState(editor))
  }
  useEffect(() => {
    if (disabled) return
    refresh()
    document.addEventListener('selectionchange', refresh)
    return () => document.removeEventListener('selectionchange', refresh)
    // refresh 는 지금 고른 글만 읽는다(바뀌는 값을 품지 않는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled])
  const withEditor = (action: (editor: HTMLElement) => void) => () => {
    const editor = activeMemoEditor()
    if (editor !== null) action(editor)
  }
  const after = () => {
    refresh()
    onCommand()
  }
  const blockOptions = BLOCK_KINDS.map(([kind, name, hint]) => ({ value: kind, label: t(name), hint: t(hint), className: `format-bar-block-${kind}` }))
  const tableItems = ([
    ['insert', '표 넣기 (3×3)', '| 칸 | 칸 | 붙여 넣기도 됨', (editor: HTMLElement) => insertTable(editor, 3, 3), false],
    ['row', '줄 더하기', '마지막 칸에서 Tab', (editor: HTMLElement) => { addTableRow(editor) }, true],
    ['column', '칸 더하기', '', (editor: HTMLElement) => { addTableColumn(editor) }, true],
    ['delete-row', '줄 빼기', '', (editor: HTMLElement) => { deleteTableRow(editor) }, true],
    ['delete-column', '칸 빼기', '', (editor: HTMLElement) => { deleteTableColumn(editor) }, true],
  ] as const).map(([key, name, hint, action, needsTable]) => ({
    key,
    label: t(name),
    hint: hint === '' ? undefined : t(hint),
    disabled: needsTable && !state.inTable,
    onSelect: withEditor(action),
  }))
  return (
    <FormatBar
      label={t('메모 서식')}
      className="memo-format-bar"
      tourTarget="format-bar"
      disabled={disabled}
      onCommand={after}
      block={{
        value: disabled ? 'p' : state.block,
        options: blockOptions,
        onChange: (value) => {
          if (value === 'hr') {
            run('insertHorizontalRule')
            return
          }
          // 「본문」은 지금 모양을 한 번 더 고른 것과 같다(되돌리기)
          withEditor((editor) => setBlockKind(editor, value === 'p' ? currentBlockKind(editor) : value as MemoBlockKind))()
        },
      }}
      marks={{
        bold: { active: state.bold, onToggle: () => run('bold') },
        italic: { active: state.italic, onToggle: () => run('italic') },
        underline: { active: state.underline, onToggle: () => run('underline') },
        strike: { active: state.strike, onToggle: () => run('strikeThrough') },
        code: { active: state.code, onToggle: withEditor(toggleInlineCode) },
      }}
      lists={{
        bullet: { active: state.bullet, onToggle: () => run('insertUnorderedList') },
        number: { active: state.number, onToggle: () => run('insertOrderedList') },
        check: { active: state.check, onToggle: withEditor(toggleChecklist) },
      }}
      slots={{ lists: <FormatMenuButton label={t('표')} icon={<Table size={16} aria-hidden="true" />} items={tableItems} disabled={disabled} onCommand={after} /> }}
      textColor={{ colors: TEXT_COLORS, onChange: (color) => run('foreColor', color) }}
      highlight={{ colors: BACK_COLORS, onChange: (color) => run('hiliteColor', color) }}
      clear={() => run('removeFormat')}
      shortcuts={{
        bold: t('Ctrl+B, **글**'),
        italic: t('Ctrl+I, *글*'),
        underline: 'Ctrl+U',
        strike: t('~~글~~'),
        code: t('Ctrl+E, `글`'),
        bullet: t('- 띄어쓰기'),
        number: t('1. 띄어쓰기'),
        check: t('[ ] 띄어쓰기'),
      }}
    />
  )
}

/** 글 끝(마지막 의미 있는 노드)을 고른다. 빈 글자 노드는 건너뛴다 */
function lastMeaningfulChild(element: HTMLElement): ChildNode | null {
  let node = element.lastChild
  while (node !== null && node.nodeType === Node.TEXT_NODE && (node.textContent ?? '') === '') node = node.previousSibling
  return node
}

/** 커서가 글 맨 끝의 빈 줄에 있다(글이 있고, 그 뒤에 Enter 로 만든 빈 줄이 하나 있다) */
function endsWithEmptyLine(element: HTMLElement): boolean {
  if ((element.textContent ?? '').trim() === '') return false
  const selection = window.getSelection()
  if (selection === null || selection.rangeCount === 0 || !selection.isCollapsed) return false
  const caret = selection.getRangeAt(0)
  if (!element.contains(caret.startContainer)) return false
  const rest = document.createRange()
  rest.setStart(caret.startContainer, caret.startOffset)
  rest.setEnd(element, element.childNodes.length)
  if (rest.toString() !== '') return false
  const last = lastMeaningfulChild(element)
  if (last instanceof HTMLElement && /^(DIV|P)$/u.test(last.tagName)) return (last.textContent ?? '') === ''
  return last instanceof HTMLBRElement && last.previousSibling instanceof HTMLBRElement
}

/** 글도 구분선도 없는 빈 칸인가(안내 글을 보일지) */
function isBlank(element: HTMLElement): boolean {
  return (element.textContent ?? '').replace(/​/gu, '').trim() === '' && element.querySelector('hr, li, pre') === null
}

function dropTrailingEmptyLine(element: HTMLElement) {
  const last = lastMeaningfulChild(element)
  last?.remove()
}

/**
 * 메모 글쓰기 칸(서식 가능). 다른 곳을 누르거나 Ctrl+Enter 면 저장, Esc 면 그만둔다.
 * onNext 가 있으면(노트의 글 블록) Ctrl+Enter, 또는 끝에서 빈 줄에 Enter 를 한 번 더 누르면 저장하고 onNext(아래에 새 글).
 */
/** 지금 열려 있는 글쓰기 칸을 id 로 찾아 「버린다」: 쓴 글은 저장하지 않고 칸이 사라진다. 메모를 지우기 전에 부른다 */
const discarders = new Map<string, Set<() => void>>()
export function discardMemoEditor(id: string): void {
  for (const discard of discarders.get(id) ?? []) discard()
}

/** 메모 칸이 직접 처리하는 키(앱 단축키를 같은 키로 바꿔 두어도 칸이 가진다) */
function isMemoOwnKey(event: globalThis.KeyboardEvent): boolean {
  const mod = event.ctrlKey || event.metaKey
  return event.key === 'Escape'
    || (event.key === 'Enter' && mod)
    || (mod && !event.altKey && !event.shiftKey && letterKeyOf(event) === 'e')
    || (event.ctrlKey && event.altKey && /^[0-3]$/u.test(event.key))
}

/** 메모 칸 안에서도 앱(document)까지 올려 보낼 키: 글 쓰는 칸에서 되는 앱 명령(Ctrl+F 등). 편집 키와 Esc 는 아니다 */
function passesToApp(event: globalThis.KeyboardEvent): boolean {
  if (isMemoOwnKey(event)) return false
  const command = resolveAppShortcut(event)
  return command !== null && command !== 'escape' && getShortcutDef(command)?.scope === 'app'
}

export function MemoEditor({ initialText, initialHtml, placeholder = t('메모를 쓰세요'), label = t('메모'), onSave, onCancel, onNext, discardEmptyOnBlur = false, discardId }: {
  /** 이 id 로 discardMemoEditor 를 부르면 쓴 글을 저장하지 않고 버린다(칸 안의 지우기 단추는 포커스를 잃게 하지 않아 사라질 때 저장되어 버린다) */
  readonly discardId?: string
  /** 비운 채 다른 곳을 누르면 저장하지 않고 그만둔다(새 메모). Ctrl+Enter 로는 빈 채로도 남길 수 있다 */
  readonly discardEmptyOnBlur?: boolean
  readonly initialText: string
  readonly initialHtml?: string
  readonly placeholder?: string
  readonly label?: string
  readonly onSave: (content: MemoContent) => void
  readonly onCancel: () => void
  readonly onNext?: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const doneRef = useRef(false)
  const [empty, setEmpty] = useState(initialText.trim() === '')
  const formatSlot = useContext(MemoFormatSlotContext)
  const hasTopBarSlot = useHasTopBarSlot()

  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    element.innerHTML = memoDisplayHtml(initialText, initialHtml)
    restoreInlineStyles(element)
    element.focus()
    const range = document.createRange()
    range.selectNodeContents(element)
    range.collapse(false)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    // 처음 한 번만 채운다(그 뒤로는 사람이 쓰는 대로 둔다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 지금 칸의 글과 서식. 서식이 없어도 Markdown 으로 읽으면 쓴 글과 달라지는 글(`2026. 11. 15.` · `---`)은 그대로 보이는 HTML 을 함께 남긴다 */
  const snapshot = (): MemoContent => {
    const element = ref.current
    const text = element === null ? '' : memoPlainText(element)
    if (text === '') return { text: '', html: '' }
    const html = sanitizeMemoHtml(element?.innerHTML ?? '')
    return { text, html: hasMemoFormatting(html) ? html : literalHtmlIfNeeded(text) }
  }

  // 이 칸이 아는 저장된 글. 쓰는 사이 다른 프로그램이 같은 글을 바꾸면(initialText 가 달라진다) 그 글을 덮어쓰지 않는다
  const latestRef = useRef<MemoContent>({ text: initialText, html: initialHtml ?? '' })
  latestRef.current = { text: initialText, html: initialHtml ?? '' }
  const baselineRef = useRef(initialText)
  const dirtyRef = useRef(false)
  const observerRef = useRef<MutationObserver | null>(null)
  const isDirty = () => {
    if (observerRef.current?.takeRecords().length) dirtyRef.current = true
    return dirtyRef.current
  }
  /** 저장할 내용. null 이면 저장하지 않는다: 쓴 것이 없는데 글이 밖에서 바뀌었으면 바뀐 글이 이긴다. 쓴 것이 있으면 둘을 이어서 둘 다 남긴다 */
  const contentToSave = (): MemoContent | null => {
    const mine = snapshot()
    const external = latestRef.current
    if (external.text === baselineRef.current) {
      baselineRef.current = mine.text
      return mine
    }
    if (!isDirty()) return null
    baselineRef.current = external.text
    if (external.text === mine.text) return mine
    const html = mine.html === '' && external.html === '' ? '' : sanitizeMemoHtml(`${memoDisplayHtml(mine.text, mine.html)}${memoDisplayHtml(external.text, external.html)}`)
    announceAction(t('다른 프로그램이 바꾼 글을 아래에 함께 남겼습니다.'))
    return { text: mine.text + '\n\n' + external.text, html }
  }

  const finish = (save: boolean) => {
    if (doneRef.current) return
    doneRef.current = true
    if (!save) {
      onCancel()
      return
    }
    const content = contentToSave()
    if (content === null) onCancel()
    else onSave(content)
  }

  // 포커스를 잃지 않고 칸이 사라지는 길(화면 전환 · 칸 닫기)과 창 닫기 · Vault 바꾸기 전에도 쓴 글을 저장한다. 고친 것이 없으면 아무것도 하지 않는다
  const commitPending = () => {
    const dirty = isDirty()
    const element = ref.current
    if (doneRef.current || !dirty || element === null) return
    if (discardEmptyOnBlur && memoPlainText(element).trim() === '') return
    const content = contentToSave()
    dirtyRef.current = false
    if (content !== null) onSave(content)
  }
  const commitRef = useRef(commitPending)
  commitRef.current = commitPending
  useLayoutEffect(() => {
    // 다시 붙을 때(StrictMode 의 마운트 → 정리 → 마운트) 정리에서 세운 「끝남」을 되돌린다. 안 그러면 쓰기 전부터 저장이 막힌다
    doneRef.current = false
    const element = ref.current
    if (element !== null && typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver(() => { dirtyRef.current = true })
      observer.observe(element, { childList: true, subtree: true, characterData: true, attributes: true })
      observerRef.current = observer
    }
    const unregister = registerEditorFlusher(() => commitRef.current())
    const discard = () => { doneRef.current = true }
    const group = discardId === undefined ? undefined : discarders.get(discardId) ?? new Set<() => void>()
    if (discardId !== undefined && group !== undefined) {
      group.add(discard)
      discarders.set(discardId, group)
    }
    return () => {
      if (discardId !== undefined && group !== undefined) {
        group.delete(discard)
        if (group.size === 0 && discarders.get(discardId) === group) discarders.delete(discardId)
      }
      unregister()
      commitRef.current()
      doneRef.current = true
      observerRef.current?.disconnect()
      observerRef.current = null
    }
  }, [])

  return (
    <div className="pdf-memo-editor-wrap">
      {(() => {
        const bar = <MemoFormatBar onCommand={() => setEmpty(ref.current === null || isBlank(ref.current))} />
        // 서식 줄은 상단바 도구줄(노트 칸이 만지는 칸일 때만 있는 자리)에 포털로만 그린다. 그 칸을 만지지 않아 자리가 없을 때 카드 안으로 뛰어들면 글이 밀린다 — 상단바가 있는 앱에서는 아무것도 그리지 않는다(칸 안에 두는 것은 상단바가 없는 시험 · 단독일 때뿐)
        if (formatSlot !== null) return createPortal(bar, formatSlot)
        return hasTopBarSlot ? null : bar
      })()}
      <div
        ref={ref}
        className={`pdf-memo-editor${empty ? ' pdf-memo-editor-empty' : ''}`}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        contentEditable
        suppressContentEditableWarning
        onInput={(event) => {
          // 브라우저가 넣은 style(글자색 · 되돌리기로 돌아온 색)은 CSP 가 막으므로 바로 다시 입힌다
          restoreInlineStyles(event.currentTarget)
          setEmpty(isBlank(event.currentTarget))
        }}
        onPointerDown={(event) => {
          // 할 일 칸의 네모를 누르면 체크만 바꾼다(커서는 옮기지 않는다)
          const item = checkItemAt(event.target, event.clientX)
          if (item === null) return
          event.preventDefault()
          toggleCheckItem(item)
        }}
        onClick={(event) => {
          // 칸 안의 링크는 따라가지 않는다(고치는 중이다). 열기는 저장된 메모를 눌러서 한다
          if (event.target instanceof Element && event.target.closest('a') !== null) event.preventDefault()
        }}
        onPaste={(event) => {
          const plain = event.clipboardData.getData('text/plain')
          const pastedHtml = event.clipboardData.getData('text/html')
          const hasImageFile = [...event.clipboardData.items].some((item) => item.kind === 'file' && item.type.startsWith('image/'))
          if (insideCodeBlock(event.currentTarget)) {
            // 코드 블록에는 글 그대로(서식 없이)
            event.preventDefault()
            document.execCommand('insertText', false, plain)
          } else if (/<img\b/iu.test(pastedHtml)) {
            // 메모에는 그림을 남기지 않는다. 붙일 때 보이다가 저장하면 사라지는 일이 없도록 처음부터 그림을 빼고 붙인다
            event.preventDefault()
            const cleaned = sanitizeMemoHtml(pastedHtml)
            if (cleaned.replace(/<[^>]*>/gu, '').trim() !== '') document.execCommand('insertHTML', false, cleaned)
          } else if (hasImageFile && pastedHtml === '' && plain === '') {
            // 그림 파일만 붙이면 아무것도 넣지 않는다
            event.preventDefault()
          } else if (!event.clipboardData.types.includes('text/html') && looksLikeMarkdown(plain)) {
            // Markdown 글(``` 코드, - 목록 …)은 서식으로 바꿔 넣는다
            event.preventDefault()
            document.execCommand('insertHTML', false, plainMemoTextToHtml(plain))
          }
        }}
        onBlur={(event) => {
          // 같은 카드 안(서식 도구·카테고리 고르기 등)으로 옮겨 간 것은 쓰기를 끝낸 게 아니다
          const card = event.currentTarget.closest('.pdf-memo-card, .pdf-memo-list-row, .pdf-box-card')
          if (event.relatedTarget instanceof Node && card?.contains(event.relatedTarget)) return
          // 다른 앱으로 갔다 오는 것(창 전체가 포커스를 잃음)은 쓰기를 끝낸 게 아니다 — 돌아오면 그대로 이어 쓴다
          if (typeof document.hasFocus === 'function' && !document.hasFocus()) return
          finish(!(discardEmptyOnBlur && memoPlainText(event.currentTarget).trim() === ''))
        }}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          if (!passesToApp(event.nativeEvent)) event.stopPropagation()
          const element = event.currentTarget
          const handled = (done: boolean) => {
            if (done) {
              event.preventDefault()
              setEmpty(isBlank(element))
            }
            return done
          }
          if (imeKey(event)) {
            // 한글을 조합하는 중에는 Esc · Ctrl+Enter 도 조합을 끝내는 키다. 칸을 그만두거나 저장하지 않는다
          } else if (event.key === 'Escape') {
            event.preventDefault()
            finish(false)
          } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            finish(true)
            onNext?.()
          } else if ((event.ctrlKey || event.metaKey) && !event.altKey && letterKeyOf(event) === 'z' && (event.shiftKey ? redoTableEdit(element) : undoTableEdit(element))) {
            handled(true)
          } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && letterKeyOf(event) === 'y' && redoTableEdit(element)) {
            handled(true)
          } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && letterKeyOf(event) === 'e') {
            event.preventDefault()
            toggleInlineCode(element)
          } else if (event.ctrlKey && event.altKey && /^[0-3]$/u.test(event.key)) {
            const kind = (['p', 'h2', 'h3', 'h4'] as const)[Number(event.key)]!
            event.preventDefault()
            setBlockKind(element, kind === 'p' ? currentBlockKind(element) : kind)
          } else if (event.key === 'Tab' && !event.ctrlKey && !event.altKey) {
            // 표 안이면 다음(앞) 칸으로, 마지막 칸이면 줄을 더한다
            handled(moveTableCell(element, event.shiftKey) || handleMemoTab(element, event.shiftKey))
          } else if (event.key === 'Backspace' && !event.ctrlKey) {
            handled(handleMemoBackspace(element))
          } else if (event.key === ' ' && !event.ctrlKey) {
            handled(applyBlockMarkdown(element, 'space'))
          } else if ((event.key === '`' || event.key === '*' || event.key === '~') && !event.ctrlKey && !event.altKey) {
            handled(applyInlineMarkdown(element, event.key))
          } else if (event.key === 'Enter' && !event.shiftKey && handled(handleMemoEnter(element))) {
            // 코드 블록 안 줄바꿈, 인용·코드 블록 빠져나오기, ``` · --- 바꾸기
          } else if (event.key === 'Enter' && !event.shiftKey && onNext !== undefined && endsWithEmptyLine(event.currentTarget)) {
            // 끝의 빈 줄에서 한 번 더 Enter: 빈 줄을 지우고 이 글은 저장, 아래에 새 글
            event.preventDefault()
            dropTrailingEmptyLine(event.currentTarget)
            finish(true)
            onNext()
          }
        }}
      />
    </div>
  )
}

/**
 * 저장된 메모를 서식 그대로 보인다. 누르면 고치기.
 * onChange 가 있으면 할 일 칸의 네모를 눌러 고치기 없이 바로 체크한다.
 */
export function MemoNoteView({ note, noteHtml, onEdit, onChange }: {
  readonly note: string | undefined
  readonly noteHtml: string | undefined
  readonly onEdit: () => void
  readonly onChange?: (content: MemoContent) => void
}) {
  const viewRef = useRef<HTMLDivElement>(null)
  const displayHtml = useMemo(() => memoDisplayHtml(note, noteHtml), [note, noteHtml])
  // 저장된 서식(글자색 등)의 style="" 는 제품 빌드 CSP 가 막으므로 CSSOM 으로 다시 입힌다
  useLayoutEffect(() => {
    if (viewRef.current !== null) restoreInlineStyles(viewRef.current)
  }, [displayHtml])
  return (
    <div
      ref={viewRef}
      className="pdf-memo-card-text"
      role="button"
      tabIndex={0}
      aria-label={t('메모 고치기')}
      onClick={(event) => {
        // 메모 안의 링크는 앱의 바깥 링크 확인을 거쳐 연다(웹뷰가 직접 가지 않는다)
        const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
        if (anchor !== null && event.currentTarget.contains(anchor)) {
          event.preventDefault()
          event.stopPropagation()
          const href = anchor.getAttribute('href') ?? ''
          if (isOpenableUrl(href)) requestExternalLink(href)
          return
        }
        const item = onChange === undefined ? null : checkItemAt(event.target, event.clientX)
        if (item === null || onChange === undefined) {
          onEdit()
          return
        }
        event.stopPropagation()
        const nth = checkItemIndex(event.currentTarget, item)
        if ((noteHtml ?? '').trim() === '') {
          // 글만 있는 메모(- [ ] …)는 글을 고친다
          const next = togglePlainCheck(note ?? '', nth)
          if (next !== null) onChange({ text: next, html: '' })
          return
        }
        const copy = document.createElement('div')
        copy.innerHTML = memoDisplayHtml(note, noteHtml)
        const target = copy.querySelectorAll('ul[data-type="check"] > li')[nth]
        if (target instanceof HTMLLIElement) toggleCheckItem(target)
        onChange({ text: note ?? '', html: sanitizeMemoHtml(copy.innerHTML) })
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          onEdit()
        }
      }}
      dangerouslySetInnerHTML={{ __html: displayHtml }}
    />
  )
}
