import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { CodeBlock, Image as ImageIcon, Link as LinkIcon, Minus, Quotes, Table as TableIcon } from '@phosphor-icons/react'
import { roundTripChanges } from '../../../core/markdownEditCodec'
import { type MarkdownEditMode } from '../../../core/markdownEditMode'
import { imageExtensionFor, isImageFile } from '../../../core/markdownImage'
import { type MarkdownThemeId } from '../../../core/markdownTheme'
import { type EditSessionState, type MarkdownEditSession } from '../../../core/markdownEditSession'
import { markdownAbsolutePath, readMarkdownDisk } from '../../../bridge/markdownFile'
import { saveMarkdownImage } from '../../../bridge/markdownImages'
import { PDF_IMAGE_DROP_EVENT, type PdfImageDropDetail } from '../../../pdf/pdfImageInput'
import { FormatBar, FormatButton, FormatMenuButton, type FormatMenuItem } from '../../../ui/format/FormatBar'
import type { SelectOption } from '../../../ui/Select'
import { t } from '../../../i18n'
import { announceAction } from '../../actionFeedback'
import { registerEditorFlusher } from '../../editorFlush'
import { claimMarkdownSession, createMarkdownSession, releaseMarkdownSession, type MarkdownSessionEntry } from './editSessions'
import { IDLE_FORMAT_STATE, type EditorHandle, type FormatCommand, type FormatState, type TableOperation } from './editorHandle'
import { MarkdownSourceEditor } from './MarkdownSourceEditor'
import { MarkdownSplit } from './MarkdownSplit'
import { MarkdownEditSearch } from './MarkdownEditSearch'
import { MarkdownWysiwyg } from './MarkdownWysiwyg'
import { markdownThemeVars } from '../../../core/markdownTheme'
import { useCtrlWheelZoom } from './useCtrlWheelZoom'
import { letterKeyOf } from '../../../core/letterKey'
import '../../../ui/markdown-edit.css'

/**
 * Markdown 문서를 고치는 칸(편집 · 원문 · 나란히). 파일 읽기 · 자동 저장 · 충돌 확인은 MarkdownEditSession 이 하고, 이 칸은 서식 줄과 안내줄을 그린다.
 * 사용자가 고치지 않은 파일은 쓰지 않는다. 방식을 바꿔도 글은 그대로 이어진다(세션이 지금 글을 쥐고 있다).
 */
export interface MarkdownEditPaneProps {
  /** 아래 막대의 절 이동(제목 목록은 오른쪽 막대와 같다): 지금 절 알리기 · 가자는 요청 */
  readonly onSectionsChange?: (current: number, count: number) => void
  readonly sectionRequest?: { readonly index: number; readonly nonce: number } | null
  /** 탭 경로(Vault 상대 경로 · 참조 문서의 절대 경로) */
  readonly path: string
  readonly vaultRoot: string
  readonly title: string
  readonly theme: MarkdownThemeId
  readonly zoom: number
  /** Ctrl+휠로 배율을 바꾼다(읽기 화면과 같다) */
  readonly onZoomChange?: (value: number) => void
  readonly mode: MarkdownEditMode
  readonly onModeChange: (mode: MarkdownEditMode) => void
  /** 앱이 아는 이 문서의 글(파일 감시가 밖의 변경을 알려 온다) */
  readonly externalText: string | undefined
  /** 저장이 끝났다(앱의 문서 글 · 검색 색인을 맞춘다) */
  readonly onSaved: (path: string, text: string) => void
  /** 새로 만든 문서처럼 열자마자 쓰기 시작할 때 */
  readonly autoFocus?: boolean
  /** 왼쪽 바 「이 문서」 검색이 들어갈 자리(이 칸이 검색을 받을 때만) · 검색어(읽기 화면과 함께 쓴다) */
  readonly searchSlot?: HTMLElement | null
  readonly searchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
}

type Loaded =
  | { readonly kind: 'ready'; readonly session: MarkdownEditSession; readonly absolutePath: string }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'failed'; readonly message: string }

const blockOptions = (): readonly SelectOption[] => [
  { value: 'paragraph', label: '본문' },
  { value: 'h1', label: '제목 1', className: 'format-bar-block-h2' },
  { value: 'h2', label: '제목 2', className: 'format-bar-block-h3' },
  { value: 'h3', label: '제목 3', className: 'format-bar-block-h4' },
  { value: 'h4', label: '제목 4' },
  { value: 'h5', label: '제목 5' },
  { value: 'h6', label: '제목 6' },
  { value: 'codeBlock', label: '코드 블록', className: 'format-bar-block-pre' },
].map((option) => ({ ...option, label: t(option.label) }))

const sameState = (a: FormatState, b: FormatState): boolean => (Object.keys(a) as (keyof FormatState)[]).every((key) => a[key] === b[key])

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function useEditSession(path: string, vaultRoot: string, onSaved: (path: string, text: string) => void): Loaded | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const savedRef = useRef(onSaved)
  savedRef.current = onSaved
  useEffect(() => {
    let alive = true
    let held: MarkdownSessionEntry | null = null
    setLoaded(null)
    void (async () => {
      try {
        const absolutePath = await markdownAbsolutePath(vaultRoot, path)
        if (!alive) return
        const notify = (savedPath: string, text: string) => savedRef.current(savedPath, text)
        // 저장하지 못한 고침을 맡아 둔 세션이 있으면 디스크를 다시 읽지 않고 이어받는다
        let entry = claimMarkdownSession(vaultRoot, path)
        let reused = entry !== null
        if (entry === null) {
          const disk = await readMarkdownDisk(absolutePath)
          if (!alive) return
          if (disk === null) { setLoaded({ kind: 'unsupported' }); return }
          // 읽는 사이에 맡겨진 것이 있을 수 있다
          entry = claimMarkdownSession(vaultRoot, path)
          reused = entry !== null
          entry ??= createMarkdownSession(vaultRoot, path, disk, notify)
        }
        held = entry
        entry.onSaved = notify
        setLoaded({ kind: 'ready', session: entry.session, absolutePath })
        // 이어받은 세션: 맡아 둔 사이에 디스크가 바뀌었는지 본다
        if (reused) void entry.session.checkDisk()
      } catch (error) {
        if (alive) setLoaded({ kind: 'failed', message: errorMessage(error) })
      }
    })()
    return () => {
      alive = false
      // 닫거나 다른 문서로 가기 전에 쓰지 않은 고침을 내린다. 못 내리면 다시 열 때까지 맡아 둔다
      if (held !== null) releaseMarkdownSession(held)
    }
  }, [path, vaultRoot])
  return loaded
}

export function MarkdownEditPane(props: MarkdownEditPaneProps) {
  const loaded = useEditSession(props.path, props.vaultRoot, props.onSaved)
  if (loaded === null) return <div className="md-edit-pane md-edit-pane-idle" data-md-edit-pane={props.path} />
  if (loaded.kind !== 'ready') {
    return (
      <div className="md-edit-pane" data-md-edit-pane={props.path}>
        <div className="md-edit-bar md-edit-bar-warn" role="status">
          <span className="md-edit-bar-text">{loaded.kind === 'unsupported' ? t('이 파일은 UTF-8이 아니어서 여기서 고칠 수 없습니다.') : t('파일을 읽지 못했습니다: {message}', { message: loaded.message })}</span>
        </div>
      </div>
    )
  }
  return <ReadyPane {...props} session={loaded.session} absolutePath={loaded.absolutePath} />
}

function ReadyPane({ session, absolutePath, path, vaultRoot, title, theme, zoom, onZoomChange, mode, onModeChange, externalText, autoFocus = false, onSectionsChange, sectionRequest, searchSlot = null, searchQuery = '', onSearchQueryChange }: MarkdownEditPaneProps & { readonly session: MarkdownEditSession; readonly absolutePath: string }) {
  const [state, setState] = useState<EditSessionState>(session.state)
  useEffect(() => {
    setState(session.state)
    return session.subscribe(() => setState(session.state))
  }, [session])
  // 밖에서 바뀐 글(파일 감시)
  // 처음 그릴 때의 값은 앱이 전에 읽어 둔 것이라 방금 디스크에서 읽은 글보다 옛 것일 수 있다: 그 뒤에 바뀐 것만 받는다
  const seenExternalRef = useRef({ session, text: externalText })
  useEffect(() => {
    const seen = seenExternalRef.current
    if (seen.session === session && seen.text === externalText) return
    seenExternalRef.current = { session, text: externalText }
    if (seen.session === session && externalText !== undefined) session.externalText(externalText)
  }, [externalText, session])
  // 창이 앞으로 오면 디스크를 다시 본다
  useEffect(() => {
    const check = () => { void session.checkDisk() }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [session])
  // 창을 닫거나 Vault 를 바꾸기 전에 쓰지 않은 고침을 내린다
  useEffect(() => registerEditorFlusher(() => session.saveNow()), [session])
  const [edited, setEdited] = useState(false)
  useEffect(() => {
    if (state.dirty) setEdited(true)
  }, [state.dirty])

  // 방식이나 글이 밖에서 바뀌면 편집 칸을 새 글로 다시 올린다. 지금 글은 세션이 쥐고 있다(아직 사라지지 않은 옛 칸에서 받는다)
  const seed = useMemo(() => {
    const text = session.text()
    session.adopt(text)
    return text
  }, [session, mode, state.revision])
  const lossy = useMemo(() => mode === 'wysiwyg' && roundTripChanges(seed), [mode, seed])
  const [lossyDismissed, setLossyDismissed] = useState(false)
  useEffect(() => { setLossyDismissed(false) }, [state.revision])

  const handleRef = useRef<EditorHandle | null>(null)
  // Ctrl+휠 배율: 편집 · 원문 · 나란히 어디서든 읽기 화면처럼
  const paneRef = useRef<HTMLDivElement | null>(null)
  const zoomPointerRef = useRef<{ readonly x: number; readonly y: number } | null>(null)
  useCtrlWheelZoom(paneRef, zoom, onZoomChange, zoomPointerRef)
  const [format, setFormat] = useState<FormatState>(IDLE_FORMAT_STATE)
  const onReady = useCallback((handle: EditorHandle | null) => { handleRef.current = handle }, [])
  const onState = useCallback((next: FormatState) => setFormat((current) => (sameState(current, next) ? current : next)), [])
  const onEdit = useCallback((getText: () => string) => session.edit(getText), [session])

  const [linkPrompt, setLinkPrompt] = useState<string | null>(null)
  const linkInputRef = useRef<HTMLInputElement | null>(null)
  const openLink = useCallback(() => {
    const handle = handleRef.current
    if (handle === null) return
    setLinkPrompt(handle.linkAt() ?? '')
  }, [])
  useEffect(() => {
    if (linkPrompt !== null) linkInputRef.current?.focus()
  }, [linkPrompt === null])
  const closeLink = () => { setLinkPrompt(null); handleRef.current?.focus() }

  // 그림: 붙여 넣기 · 끌어 놓기 · 단추. 문서 옆 images/ 에 저장하고 상대 경로 링크를 넣는다
  const insertImageFiles = useCallback(async (files: readonly File[]) => {
    for (const file of files) {
      if (!isImageFile(file)) continue
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const saved = await saveMarkdownImage(absolutePath, bytes, imageExtensionFor(file.name, file.type))
        handleRef.current?.insertImage(saved.link, '')
      } catch {
        announceAction(t('그림을 저장하지 못했습니다'))
      }
    }
  }, [absolutePath])
  // 탐색기에서 끌어 놓은 그림 파일(앱이 놓은 점 아래의 이 칸에 알려 준다): 놓은 자리에 붙여 넣기처럼 넣는다
  useEffect(() => {
    const element = paneRef.current
    if (element === null) return undefined
    const onDropPaths = (event: Event) => {
      const detail = (event as CustomEvent<PdfImageDropDetail>).detail
      void (async () => {
        try {
          const { readFile } = await import('@tauri-apps/plugin-fs')
          const files = await Promise.all(detail.paths.map(async (dropped) => new File([await readFile(dropped) as BlobPart], dropped.split(/[\\/]/u).pop() ?? 'image')))
          handleRef.current?.placeCaret(detail.point.x, detail.point.y)
          await insertImageFiles(files)
        } catch {
          announceAction(t('그림을 저장하지 못했습니다'))
        }
      })()
    }
    element.addEventListener(PDF_IMAGE_DROP_EVENT, onDropPaths)
    return () => element.removeEventListener(PDF_IMAGE_DROP_EVENT, onDropPaths)
  }, [insertImageFiles])
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const pickImage = useCallback(() => { imageInputRef.current?.click() }, [])
  // 글자 수 · 단어 수(편집 화면에서만)
  const [stats, setStats] = useState<{ readonly chars: number; readonly words: number } | null>(null)
  useEffect(() => { if (mode !== 'wysiwyg') setStats(null) }, [mode])

  const run = (command: FormatCommand) => handleRef.current?.run(command)
  const table = (operation: TableOperation) => handleRef.current?.table(operation)
  const tableItems: readonly FormatMenuItem[] = [
    { key: 'insert', label: t('표 넣기'), onSelect: () => run('table') },
    ...(mode === 'wysiwyg'
      ? ([
        ['rowBefore', '위에 줄 넣기'], ['rowAfter', '아래에 줄 넣기'], ['columnBefore', '왼쪽에 칸 넣기'], ['columnAfter', '오른쪽에 칸 넣기'],
        ['deleteRow', '줄 지우기'], ['deleteColumn', '칸 지우기'], ['deleteTable', '표 지우기'],
      ] as const).map(([key, label]): FormatMenuItem => ({ key, label: t(label), disabled: !format.inTable, onSelect: () => table(key) }))
      : []),
  ]

  const toggle = (id: 'bold' | 'italic' | 'strike' | 'code') => ({ active: format[id], onToggle: () => run(id) })
  const strip = (
    <div className="md-edit-strip" data-format-fold-host>
      <FormatBar
        label={t('Markdown 서식')}
        hostKind="toolbar"
        className="md-edit-format"
        block={{ value: format.block, options: blockOptions(), onChange: (value) => run(value as FormatCommand) }}
        marks={{ bold: toggle('bold'), italic: toggle('italic'), strike: toggle('strike'), code: toggle('code') }}
        lists={{
          bullet: { active: format.bullet, onToggle: () => run('bullet') },
          number: { active: format.number, onToggle: () => run('number') },
          check: { active: format.task, onToggle: () => run('task') },
        }}
        shortcuts={{ bold: 'Ctrl+B', italic: 'Ctrl+I', strike: 'Ctrl+Shift+S', code: 'Ctrl+Shift+E' }}
        extras={[
          {
            key: 'insert',
            node: (
              <>
                <FormatButton label={t('링크')} shortcut="Ctrl+K" active={format.link || linkPrompt !== null} onPress={openLink}><LinkIcon size={16} aria-hidden="true" /></FormatButton>
                <FormatButton label={t('인용')} active={format.quote} onPress={() => run('quote')}><Quotes size={16} aria-hidden="true" /></FormatButton>
                <FormatButton label={t('코드 블록')} active={format.block === 'codeBlock'} onPress={() => run('codeBlock')}><CodeBlock size={16} aria-hidden="true" /></FormatButton>
                <FormatMenuButton label={t('표')} icon={<TableIcon size={16} aria-hidden="true" />} items={tableItems} />
                <FormatButton label={t('그림 넣기')} onPress={() => imageInputRef.current?.click()}><ImageIcon size={16} aria-hidden="true" /></FormatButton>
                <FormatButton label={t('구분선')} onPress={() => run('rule')}><Minus size={16} aria-hidden="true" /></FormatButton>
              </>
            ),
          },
        ]}
      />
      {mode === 'wysiwyg' && stats !== null ? (
        <span className="md-edit-count" aria-label={t('글자 수와 단어 수')} title={t('글자 수(공백 빼고) · 단어 수')}>
          {t('{chars}자 · {words}단어', { chars: stats.chars.toLocaleString('en-US'), words: stats.words.toLocaleString('en-US') })}
        </span>
      ) : null}
      <span className="md-edit-status" role="status" data-state={state.error !== null ? 'error' : state.saving ? 'saving' : state.dirty ? 'dirty' : edited ? 'saved' : 'idle'}>
        {state.error !== null ? t('저장하지 못했습니다') : state.saving ? t('저장 중…') : state.dirty ? t('저장 안 됨') : edited ? t('저장됨') : ''}
      </span>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void insertImageFiles(files)
        }}
      />
    </div>
  )

  // 버블 단계에서 멈춘다: 캡처에서 멈추면 안쪽 편집기 · 글 칸까지 키가 가지 않는다
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    // 저장(Ctrl+S)과 링크(Ctrl+K)는 이 칸이 받는다: 앱의 같은 단축키(명령 팔레트)로 넘어가지 않게
    const key = letterKeyOf(event)
    if (key === 's' || key === 'k') event.stopPropagation()
    // 저장은 여기서 한다: 웹뷰 단축키 막이(nativeKeyGuard)가 먼저 preventDefault 한 키를 ProseMirror 는 처리하지 않는다
    if (key === 's') { event.preventDefault(); void session.saveNow() }
  }

  const common = { autoFocus, onEdit, onState, onReady, onImageFiles: (files: readonly File[]) => { void insertImageFiles(files) }, onLinkKey: openLink, onPickImage: pickImage, onStats: setStats, onSectionsChange, sectionRequest }
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const key = `${mode}:${state.revision}`
  const body = mode === 'wysiwyg'
    ? <MarkdownWysiwyg key={key} seed={seed} path={path} vaultRoot={vaultRoot} title={title} theme={theme} zoom={zoom} zoomPointerRef={zoomPointerRef} {...common} />
    : mode === 'source'
      ? <MarkdownSourceEditor key={key} seed={seed} zoom={zoom} {...common} />
      : <MarkdownSplit key={key} source={{ seed, zoom, ...common }} preview={{ path, vaultRoot, theme, zoom, title, zoomPointerRef }} />

  return (
    <div ref={paneRef} className="md-edit-pane" data-md-edit-pane={path} data-mode={mode} style={markdownThemeVars(theme, zoom)} onKeyDown={onKeyDown}>
      {strip}
      {linkPrompt === null ? null : (
        <form
          className="md-edit-bar md-edit-link"
          onSubmit={(event) => {
            event.preventDefault()
            handleRef.current?.setLink(linkPrompt)
            closeLink()
          }}
        >
          <input
            ref={linkInputRef}
            className="md-edit-link-input"
            type="text"
            value={linkPrompt}
            placeholder={t('링크 주소')}
            aria-label={t('링크 주소')}
            spellCheck={false}
            onChange={(event) => setLinkPrompt(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeLink() } }}
          />
          <button type="submit" className="md-edit-bar-button md-edit-bar-primary">{t('확인')}</button>
          {format.link ? <button type="button" className="md-edit-bar-button" onClick={() => { handleRef.current?.setLink(''); closeLink() }}>{t('링크 떼기')}</button> : null}
          <button type="button" className="md-edit-bar-button" onClick={closeLink}>{t('취소')}</button>
        </form>
      )}
      {state.conflict === null ? null : (
        <div className="md-edit-bar md-edit-bar-warn" role="alert">
          <span className="md-edit-bar-text">{t('파일이 다른 곳에서 바뀌었습니다.')}</span>
          <button type="button" className="md-edit-bar-button" onClick={() => session.takeTheirs()}>{t('그쪽 내용 불러오기')}</button>
          <button type="button" className="md-edit-bar-button md-edit-bar-primary" onClick={() => { void session.keepMine() }}>{t('내 내용으로 덮어쓰기')}</button>
        </div>
      )}
      {state.error === null ? null : (
        <div className="md-edit-bar md-edit-bar-warn" role="alert">
          <span className="md-edit-bar-text">{state.error}</span>
          <button type="button" className="md-edit-bar-button" onClick={() => { void session.saveNow() }}>{t('다시 저장')}</button>
        </div>
      )}
      {lossy && !lossyDismissed ? (
        <div className="md-edit-bar" role="status">
          <span className="md-edit-bar-text">{t('이 문서는 편집 화면에서 저장하면 일부 모양이 달라질 수 있습니다.')}</span>
          <button type="button" className="md-edit-bar-button md-edit-bar-primary" onClick={() => onModeChange('source')}>{t('원문으로 고치기')}</button>
          <button type="button" className="md-edit-bar-button" onClick={() => setLossyDismissed(true)}>{t('닫기')}</button>
        </div>
      ) : null}
      <div ref={bodyRef} className="md-edit-body">{body}</div>
      {searchSlot === null || onSearchQueryChange === undefined ? null : (
        <MarkdownEditSearch slot={searchSlot} bodyRef={bodyRef} query={searchQuery} onQueryChange={onSearchQueryChange} layoutKey={`${key}:${zoom}`} />
      )}
    </div>
  )
}

