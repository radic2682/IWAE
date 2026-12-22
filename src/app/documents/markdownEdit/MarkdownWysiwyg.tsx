import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import { Editor, type Extensions } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { composeMarkdown, openForEditing, type DocNode } from '../../../core/markdownEditCodec'
import { isImageFile } from '../../../core/markdownImage'
import { resolveImageFile } from '../../../core/imageRef'
import { resolveRelativePath } from '../../../core/markdown'
import { getMarkdownTheme, type MarkdownThemeId } from '../../../core/markdownTheme'
import { loadMarkdownImage } from '../MarkdownPane'
import { useMarkdownImageViewer } from '../MarkdownImageViewer'
import { MarkdownScrollbar } from '../MarkdownScrollbar'
import { useZoomAnchor } from '../useZoomAnchor'
import { useDomHeadings, useSectionNav } from './scrollHeadings'
import { BlockHandle } from './BlockHandle'
import { countText } from './blockMove'
import { EditorOverlays, type OverlayKeyHandler } from './EditorOverlays'
import { markdownEditExtensions } from './extensions'
import { openMarkdownLink } from './linkOpen'
import { letterKeyOf } from '../../../core/letterKey'
import { IDLE_FORMAT_STATE, type EditorHandle, type FormatCommand, type FormatState, type TableOperation } from './editorHandle'

/** 「편집」: 읽기 화면과 같은 글꼴 · 여백으로 보이면서 바로 고치는 칸(Tiptap). 글을 고쳤을 때만 onEdit 이 불린다 */
export interface MarkdownWysiwygProps {
  /** 처음 올릴 파일 글(앞머리 포함) */
  readonly seed: string
  /** 탭 경로(그림 경로의 기준) */
  readonly path: string
  readonly vaultRoot: string
  readonly title: string
  readonly theme: MarkdownThemeId
  readonly zoom: number
  readonly autoFocus: boolean
  readonly onEdit: (getText: () => string) => void
  readonly onState: (state: FormatState) => void
  readonly onReady: (handle: EditorHandle | null) => void
  readonly onImageFiles: (files: readonly File[]) => void
  readonly onSave: () => void
  readonly onLinkKey: () => void
  /** 슬래시 메뉴의 「그림」: 그림 파일 고르기를 연다 */
  readonly onPickImage?: () => void
  /** 글자 수 · 단어 수(글이 바뀔 때마다 잠깐 뒤에) */
  /** Ctrl+휠 배율의 포인터 자리(배율을 바꿔도 포인터 아래 글이 그대로 있게: useZoomAnchor) */
  readonly zoomPointerRef?: MutableRefObject<{ readonly x: number; readonly y: number } | null>
  /** 아래 막대의 절 이동: 지금 절 알리기 · 가자는 요청 */
  readonly onSectionsChange?: (current: number, count: number) => void
  readonly sectionRequest?: { readonly index: number; readonly nonce: number } | null
  readonly onStats?: (stats: { readonly chars: number; readonly words: number }) => void
}

const isAbsolute = (path: string): boolean => /^(?:[a-z]:[\\/]|[\\/])/iu.test(path)

/** 처음 커서 자리를 잡으려고 넣은 트랜잭션 표시 */
const CARET_SETUP = 'iwae-md-caret-setup'

export function markdownThemeVars(theme: MarkdownThemeId, zoom: number): CSSProperties {
  const tokens = getMarkdownTheme(theme).tokens
  return {
    '--md-background': tokens.background,
    '--md-foreground': tokens.foreground,
    '--md-muted': tokens.muted,
    '--md-border': tokens.border,
    '--md-link': tokens.link,
    '--md-code-background': tokens.codeBackground,
    '--md-quote-border': tokens.quoteBorder,
    '--md-max-width': tokens.maxWidth,
    '--md-zoom': String(zoom / 100),
  } as CSSProperties
}

/** 그림 한 줄(`images/a.png`)을 읽을 수 있는 blob 주소로(읽기 화면과 같은 길 · 같은 검사) */
export function makeImageResolver(path: string, vaultRoot: string): (source: string) => Promise<string | null> {
  const filePath = isAbsolute(path) ? path : `${vaultRoot.replace(/[\\/]+$/u, '')}/${path}`
  const imageRoot = isAbsolute(path) ? filePath.replace(/[\\/][^\\/]*$/u, '') : vaultRoot
  return async (source) => {
    const absolute = resolveImageFile(source, filePath, imageRoot, resolveRelativePath)
    return absolute === null ? null : loadMarkdownImage(absolute)
  }
}

function formatStateOf(editor: Editor): FormatState {
  let block: FormatCommand = 'paragraph'
  if (editor.isActive('codeBlock')) block = 'codeBlock'
  else {
    for (let level = 1; level <= 6; level += 1) {
      if (editor.isActive('heading', { level })) { block = `h${level}` as FormatCommand; break }
    }
  }
  return {
    block,
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    strike: editor.isActive('strike'),
    code: editor.isActive('code'),
    link: editor.isActive('link'),
    bullet: editor.isActive('bulletList'),
    number: editor.isActive('orderedList'),
    task: editor.isActive('taskList'),
    quote: editor.isActive('blockquote'),
    inTable: editor.isActive('table'),
  }
}

const HEADING = /^h([1-6])$/u

function runCommand(editor: Editor, command: FormatCommand): void {
  const chain = editor.chain().focus()
  switch (command) {
    case 'bold': chain.toggleBold().run(); return
    case 'italic': chain.toggleItalic().run(); return
    case 'strike': chain.toggleStrike().run(); return
    case 'code': chain.toggleCode().run(); return
    case 'bullet': chain.toggleBulletList().run(); return
    case 'number': chain.toggleOrderedList().run(); return
    case 'task': chain.toggleTaskList().run(); return
    case 'quote': chain.toggleBlockquote().run(); return
    case 'codeBlock': chain.toggleCodeBlock().run(); return
    case 'table': chain.insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(); return
    case 'rule': chain.setHorizontalRule().run(); return
    case 'paragraph': chain.setParagraph().run(); return
    case 'link': case 'image': return
    default: {
      const level = HEADING.exec(command)?.[1]
      if (level !== undefined) chain.setHeading({ level: Number(level) as 1 | 2 | 3 | 4 | 5 | 6 }).run()
    }
  }
}

function runTable(editor: Editor, operation: TableOperation): void {
  const chain = editor.chain().focus()
  switch (operation) {
    case 'rowBefore': chain.addRowBefore().run(); return
    case 'rowAfter': chain.addRowAfter().run(); return
    case 'columnBefore': chain.addColumnBefore().run(); return
    case 'columnAfter': chain.addColumnAfter().run(); return
    case 'deleteRow': chain.deleteRow().run(); return
    case 'deleteColumn': chain.deleteColumn().run(); return
    case 'deleteTable': chain.deleteTable().run(); return
  }
}

export function MarkdownWysiwyg(props: MarkdownWysiwygProps) {
  const { seed, path, vaultRoot, theme, zoom } = props
  const opened = useMemo(() => openForEditing(seed), [seed])
  const mountRef = useRef<HTMLDivElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const keys = useRef<OverlayKeyHandler | null>(null)
  const [liveEditor, setLiveEditor] = useState<Editor | null>(null)
  // 스크롤 상자는 편집기의 글 칸 자신이다(오른쪽 막대 · 배율 자리 지키기)
  const scrollRef = useRef<HTMLElement | null>(null)
  const fallbackPointer = useRef<{ readonly x: number; readonly y: number } | null>(null)
  useZoomAnchor(scrollRef, zoom, props.zoomPointerRef ?? fallbackPointer)
  const headings = useDomHeadings(scrollRef, zoom, liveEditor)
  useSectionNav(scrollRef, headings, props.onSectionsChange, props.sectionRequest, liveEditor !== null)
  const latest = useRef(props)
  latest.current = props
  const imageViewer = useMarkdownImageViewer()
  const { openImage } = imageViewer
  // 그림을 두 번 누르면 크게 본다(한 번 누르면 그림 칸을 고르는 것은 그대로)
  useEffect(() => {
    const mount = mountRef.current
    if (mount === null) return undefined
    const onDoubleClick = (event: MouseEvent) => {
      if (event.target instanceof HTMLImageElement && openImage(mount, event.target)) event.preventDefault()
    }
    mount.addEventListener('dblclick', onDoubleClick)
    return () => mount.removeEventListener('dblclick', onDoubleClick)
  }, [openImage])
  useEffect(() => {
    const element = mountRef.current
    if (element === null) return undefined
    // 칸이 사라진 뒤에도 저장할 글을 만들 수 있게, 사라질 때의 문서를 쥐어 둔다
    let finalDoc: DocNode | null = null
    const extensions: Extensions = markdownEditExtensions({ resolveImage: makeImageResolver(path, vaultRoot) })
    const editor = new Editor({
      element,
      extensions,
      content: opened.doc,
      editorProps: {
        attributes: { class: 'markdown-pane md-edit-article', role: 'textbox', 'aria-multiline': 'true', 'aria-label': latest.current.title, spellcheck: 'false' },
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []).filter(isImageFile)
          if (files.length === 0) return false
          event.preventDefault()
          latest.current.onImageFiles(files)
          return true
        },
        // Ctrl+클릭은 링크를 바로 연다(그냥 클릭은 커서만 놓는다)
        handleDOMEvents: {
          // 이미 고른 글 위에서 누르고 끌면 글을 끌어 옮기지 않고 새로 고르기 시작한다(블록 옮기기는 왼쪽 손잡이로)
          mousedown: (view, event) => {
            const { selection } = view.state
            if (event.button !== 0 || event.shiftKey || selection.empty || !(selection instanceof TextSelection)) return false
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (at === null) return false
            if (at.pos < selection.from || at.pos > selection.to) return false
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at.pos)))
            return false
          },
          // 그래도 글 끌기가 시작되면 막는다(그림 같은 노드 끌기는 그대로)
          dragstart: (view, event) => {
            if (!(view.state.selection instanceof TextSelection) || view.state.selection.empty) return false
            event.preventDefault()
            return true
          },
        },
        handleClick: (_view, _pos, event) => {
          if (!(event.ctrlKey || event.metaKey)) return false
          const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
          if (anchor === null) return false
          event.preventDefault()
          openMarkdownLink(anchor.getAttribute('href') ?? '', latest.current.path)
          return true
        },
        handleDrop: (_view, event) => {
          const files = Array.from(event.dataTransfer?.files ?? []).filter(isImageFile)
          if (files.length === 0) return false
          event.preventDefault()
          latest.current.onImageFiles(files)
          return true
        },
        handleKeyDown: (_view, event) => {
          // 슬래시 메뉴 · 떠 있는 상자가 먼저 키를 받는다(↑↓ Enter Tab Esc)
          if (keys.current?.(event) === true) { event.preventDefault(); return true }
          if (!(event.ctrlKey || event.metaKey) || event.altKey) return false
          const key = letterKeyOf(event) ?? event.key.toLowerCase()
          if (key === 's' && !event.shiftKey) { event.preventDefault(); latest.current.onSave(); return true }
          if (key === 'k' && !event.shiftKey) { event.preventDefault(); latest.current.onLinkKey(); return true }
          return false
        },
      },
      onUpdate: ({ editor: current, transaction }) => {
        // 새 문서의 제목 아래에 빈 문단을 놓는 것은 고친 것이 아니다(파일을 다시 쓰지 않는다)
        if (transaction.getMeta(CARET_SETUP) === true) return
        latest.current.onEdit(() => composeMarkdown(opened.front, finalDoc ?? (current.getJSON() as DocNode), opened.eol))
      },
    })
    const publish = () => latest.current.onState(formatStateOf(editor))
    editor.on('transaction', publish)
    // 글자 수는 글이 바뀔 때 잠깐 모아서
    let statsTimer: ReturnType<typeof setTimeout> | null = null
    const publishStats = () => { statsTimer = null; latest.current.onStats?.(countText(editor.state)) }
    const scheduleStats = () => { if (statsTimer === null) statsTimer = setTimeout(publishStats, 250) }
    editor.on('update', scheduleStats)
    publishStats()
    scrollRef.current = editor.view.dom as HTMLElement
    setLiveEditor(editor)
    const handle: EditorHandle = {
      focus: () => { editor.commands.focus() },
      run: (command) => runCommand(editor, command),
      setLink: (url) => {
        const chain = editor.chain().focus()
        if (url.trim() === '') { chain.extendMarkRange('link').unsetLink().run(); return }
        if (editor.state.selection.empty && !editor.isActive('link')) {
          chain.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run()
          return
        }
        chain.extendMarkRange('link').setLink({ href: url }).run()
      },
      linkAt: () => (editor.isActive('link') ? String(editor.getAttributes('link').href ?? '') : null),
      insertImage: (link, alt) => { editor.chain().focus().insertContent({ type: 'image', attrs: { src: link, alt } }).run() },
      table: (operation) => runTable(editor, operation),
      state: () => formatStateOf(editor),
    }
    latest.current.onReady(handle)
    latest.current.onState(formatStateOf(editor))
    if (latest.current.autoFocus) {
      // 막 만든 문서(`# 제목`)는 제목 아래 빈 줄에서 바로 쓰게 한다 — 제목 끝에 붙어 쓰이지 않게
      const last = editor.state.doc.lastChild
      if (last?.type.name === 'heading') {
        const end = editor.state.doc.content.size
        const paragraph = editor.schema.nodes.paragraph!.create()
        editor.view.dispatch(editor.state.tr.insert(end, paragraph).setMeta(CARET_SETUP, true).setMeta('addToHistory', false))
      }
      editor.commands.focus('end')
    }
    return () => {
      latest.current.onReady(null)
      latest.current.onState(IDLE_FORMAT_STATE)
      if (statsTimer !== null) clearTimeout(statsTimer)
      scrollRef.current = null
      setLiveEditor(null)
      finalDoc = editor.getJSON() as DocNode
      editor.destroy()
    }
  }, [opened, path, vaultRoot])
  return (
    <div ref={hostRef} className="markdown-pane-host md-edit-host" data-markdown-theme={theme} data-md-edit="wysiwyg" style={markdownThemeVars(theme, zoom)}>
      <div ref={mountRef} className="md-edit-mount" />
      {imageViewer.element}
      {liveEditor === null ? null : (
        <>
          <MarkdownScrollbar scrollRef={scrollRef} headings={headings} measureKey={zoom} />
          <EditorOverlays editor={liveEditor} hostRef={hostRef} path={path} keys={keys} onLinkEdit={() => latest.current.onLinkKey()} onPickImage={() => latest.current.onPickImage?.()} />
          <BlockHandle editor={liveEditor} hostRef={hostRef} />
        </>
      )}
    </div>
  )
}
