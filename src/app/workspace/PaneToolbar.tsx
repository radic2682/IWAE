import { floatingExtraWidth } from '../../ui/format/floatingToolbar'
import { useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer, DotsThree, GithubLogo, ArrowsClockwise, DownloadSimple, ClockCounterClockwise, ArrowSquareOut } from '@phosphor-icons/react'
import { CopyFileIcon, EditPagesIcon, InsertImageIcon, MarginWritingIcon, PenCaretIcon, SourceLinkIcon, VersionStackIcon } from '../../ui/icons/toolIcons'
import { TopBarToolbarContext } from '../topBarToolbar'
import { OVERLAY_TOOLS, overlayToolInfo } from '../../pdf/PdfOverlayPalette'
import { DRAW_TOOLS, isDrawTool, setLastDrawTool, setOverlayTool, useLastDrawTool, useOverlayTool } from '../../pdf/overlayToolStore'
import type { OverlayTool } from '../../pdf/PdfOverlayLayer'
import { ContextMenu } from '../../ui/ContextMenu'
import { getAppPrefs } from '../appPrefs'
import { HighlighterToolbarControl } from '../../pdf/HighlighterTool'
import { readerToolReducer, type ReaderToolAction, type ReaderToolState } from '../../core/readerTools'
import { ReaderToolbar } from '../documents/ReaderToolbar'
import { DisplayMenuButton, PdfPageLayoutButtons, PdfSplitPicker, type DisplayMode, type PdfPageLayout } from '../documents/PdfLayoutControls'
import type { PdfSplitLayoutId } from '../../core/pdfSplit'
import '../../ui/pdf-followup.css'
import '../../ui/toolbar-redesign.css'
import { t } from '../../i18n'
import { PaneIdContext } from './workspaceContext'
import { readPaneToolbarMemory, writePaneToolbarMemory } from './paneToolbarMemory'
import { modalDialogOpen } from '../../ui/modalOpen'
import '../../ui/markdown-edit.css'
import { MarkdownModeSwitch } from './MarkdownModeSwitch'
import type { MarkdownViewMode } from '../../core/markdownEditMode'

/** hand: 손 도구(PDF). 글자 위에서는 글을 고르고, 빈 곳은 잡고 끌어 화면을 옮긴다 */
export type ReaderPaneToolMode = 'hand' | 'text' | 'lasso' | 'highlight' | 'box' | 'edit'
export type PdfToolMode = ReaderPaneToolMode

interface PaneToolbarProps {
  /** 탭 종류와 같다: 'markdown' 은 흐르는 글 문서 전체(Markdown·텍스트·HTML·XML) */
  readonly kind: 'pdf' | 'markdown'
  readonly mode: ReaderPaneToolMode
  readonly onModeChange: (mode: ReaderPaneToolMode) => void
  readonly query?: string
  readonly onQueryChange?: (query: string) => void
  /** 문서 패널이 화면을 차지하고 있는가 */
  readonly fullscreen?: boolean
  readonly onToggleFullscreen?: () => void
  /** 인쇄(PDF). 주면 도구줄에 인쇄 단추가 나온다 */
  readonly onPrint?: () => void
  /** 이 문서가 판 묶음이면 지금 보는 판 이름. 주면 도구줄에 판 칩이 나온다(누르면 판 고르기 — 이 탭만 바뀐다) */
  readonly versionLabel?: string
  readonly onOpenVersions?: (anchor: DOMRect) => void
  /** 원본 출처. 주면 링크 단추가 나온다(출처 수가 배지). 누르면 출처 창 */
  readonly sourceCount?: number
  readonly onOpenSources?: () => void
  /** GitHub 와 이어진 폴더의 문서: 새 소식 확인·최신으로 받기·버전·GitHub 에서 열기 */
  readonly github?: { readonly name: string; readonly behind: number; readonly onAction: (action: 'fetch' | 'pull' | 'versions' | 'open') => void }
  /** PDF 파일을 클립보드에 복사(탐색기·메일·메신저에 붙여 넣으면 파일이 들어간다) */
  readonly onCopyFile?: () => void
  /** PDF 쪽 배치(한 장·두 장·세 장·연속). 주면 한·두·세 장 묶음과 연속 보기 단추가 나온다 */
  readonly pageLayout?: PdfPageLayout
  readonly onPageLayoutChange?: (layout: PdfPageLayout) => void
  /** 깨끗이 보기(내 표시 모두 감추기): 「표시 ▾」 메뉴의 「숨기기」 */
  readonly cleanView?: boolean
  readonly onCleanViewChange?: (clean: boolean) => void
  /** 열린 노트 표시만 보기(PDF). 주면 「표시 ▾」 메뉴에 「열린 노트 것만」 이 나온다 */
  readonly onlyOpenNotes?: boolean
  readonly onOnlyOpenNotesChange?: (on: boolean) => void
  /** 「표시 ▾」 메뉴에서 고른 값을 한 번에 알린다(주면 위 두 변경 함수 대신 쓴다: 둘을 잇달아 부르면 앞 값이 덮이므로) */
  readonly onDisplayChange?: (next: { readonly clean: boolean; readonly onlyOpenNotes: boolean }) => void
  /** 화면 나누기 배치. 주면 배치 고르는 단추가 나온다 */
  readonly splitLayout?: PdfSplitLayoutId
  readonly onSplitLayoutChange?: (id: PdfSplitLayoutId) => void
  /** 여백 필기(PDF·Markdown). 주면 편집 도구 옆에 「여백 필기」 켜고 끄는 단추가 나온다 */
  readonly marginWriting?: boolean
  readonly onMarginWritingChange?: (on: boolean) => void
  /** 쪽 편집(쪽 미리보기로 순서 바꾸기·끼워 넣기·빼기). 주면 쪽 편집 단추가 나온다 */
  readonly onEditPages?: () => void
  /** 그림 넣기(PDF). 주면 편집 도구 옆에 「그림 넣기」 단추가 나오고, 고른 그림 파일들을 이 함수에 넘긴다 */
  readonly onInsertImages?: (files: File[]) => void
  /** Markdown 보기 방식(읽기 · 편집 · 원문 · 나란히). 주면 도구줄 맨 앞에 고르개가 나오고, 고치는 방식이면 읽기 도구는 감춘다 */
  readonly markdownEdit?: {
    readonly mode: MarkdownViewMode
    readonly onChange: (mode: MarkdownViewMode) => void
    /** false 면(IWAE 에서 만들지 않은 파일) 읽기와 「편집 허용」만 보인다. 빼면 허락된 것으로 본다 */
    readonly editAllowed?: boolean
    readonly onAllowEdit?: () => void
  }
}

/**
 * 한 글자 단축키(T·P·L·A·R·O·E): 이 문서 칸이 마지막으로 만진 문서 칸일 때(enabled), 글 쓰는 칸 밖에서 편집 도구를 고른다.
 * 도구줄은 지금 만지는 칸 것만 상단바에 그려지므로, 단축키는 도구줄이 아니라 문서 칸(DocumentView)이 늘 받는다.
 */
export function useOverlayToolShortcuts(enabled: boolean, onModeChange: (mode: ReaderPaneToolMode) => void): void {
  const modeRef = useRef(onModeChange)
  modeRef.current = onModeChange
  useEffect(() => {
    if (!enabled) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (!getAppPrefs().singleKeyShortcuts) return
      // 모달 대화상자(키 목록 · 설정 …)가 떠 있으면 뒤 칸의 도구를 바꾸지 않는다
      if (modalDialogOpen()) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/iu.test(target.tagName))) return
      const info = OVERLAY_TOOLS.find((item) => item.shortcut.toLowerCase() === event.key.toLowerCase())
      if (info === undefined) return
      event.preventDefault()
      if (isDrawTool(info.id)) setLastDrawTool(info.id)
      setOverlayTool(info.id)
      modeRef.current('edit')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

export function PaneToolbar({
  kind,
  mode,
  onModeChange,
  query,
  onQueryChange,
  fullscreen = false,
  onToggleFullscreen,
  onPrint,
  versionLabel,
  onOpenVersions,
  sourceCount = 0,
  onOpenSources,
  github,
  onCopyFile,
  pageLayout,
  onPageLayoutChange,
  cleanView,
  onCleanViewChange,
  onlyOpenNotes,
  onOnlyOpenNotesChange,
  onDisplayChange,
  splitLayout,
  onSplitLayoutChange,
  onEditPages,
  onInsertImages,
  marginWriting,
  onMarginWritingChange,
  markdownEdit,
}: PaneToolbarProps) {
  const editing = markdownEdit !== undefined && markdownEdit.mode !== 'read'
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const [overlayTool, setOverlayTool] = useOverlayTool()
  const lastDraw = useLastDrawTool()
  const drawActive = mode === 'edit' && isDrawTool(overlayTool)
  const [drawMenu, setDrawMenu] = useState<{ x: number; y: number } | null>(null)
  /** 편집 도구 고르기(같은 도구를 다시 고르면 끈다). 그리기 도구면 그리기 단추에 그것이 남는다 */
  const pickTool = (id: OverlayTool, toggle = false) => {
    if (toggle && mode === 'edit' && overlayTool === id) {
      onModeChange('text')
      return
    }
    if (isDrawTool(id)) setLastDrawTool(id)
    setOverlayTool(id)
    onModeChange('edit')
  }
  const toolButton = (id: OverlayTool, extraClass = '') => {
    const info = overlayToolInfo(id)
    const active = mode === 'edit' && overlayTool === id
    return (
      <button
        key={id}
        type="button"
        className={`reader-tool-button toolbar-tool-btn pdf-compact-tool${extraClass === '' ? '' : ` ${extraClass}`}${active ? ' reader-tool-button-active toolbar-tool-btn-active tb-current' : ''}`}
        aria-label={t(info.label)}
        // 이름만 title 에: 단축키는 말풍선이 aria-keyshortcuts 로 키 모양으로 그린다
        title={t(info.label)}
        aria-keyshortcuts={info.shortcut}
        aria-pressed={active}
        onClick={(event) => {
          // 누른 단추에 초점 테두리가 남아 두 도구가 켜진 것처럼 보이지 않게
          event.currentTarget.blur()
          pickTool(id, true)
        }}
      >
        {info.icon(17, active)}
      </button>
    )
  }
  // 칸을 옮겨 만지면 이 도구줄은 사라졌다 다시 그려진다: 넘침 단계 · 검색 단추 상태는 칸마다 적어 두었다가 이어 받는다(paneToolbarMemory)
  const paneId = useContext(PaneIdContext)
  const [remembered] = useState(() => readPaneToolbarMemory(paneId, kind))
  const [toolbarState, updateToolbarState] = useReducer(readerToolReducer, remembered.reader)
  const state: ReaderToolState = {
    ...toolbarState,
    primary: mode === 'lasso' ? 'region-select' : mode === 'highlight' ? 'highlight' : mode === 'box' ? 'box-memo' : mode === 'edit' ? 'edit' : mode === 'hand' ? 'pan' : 'text-select',
  }
  const dispatch = (action: ReaderToolAction) => {
    if (action.type === 'toggle') {
      if (action.mode === 'pan') onModeChange('hand')
      else if (action.mode === 'region-select') onModeChange('lasso')
      else if (action.mode === 'highlight') onModeChange('highlight')
      else if (action.mode === 'box-memo') onModeChange(mode === 'box' ? 'text' : 'box')
      else if (action.mode === 'edit') onModeChange(mode === 'edit' ? 'text' : 'edit')
      else onModeChange('text')
      return
    }
    updateToolbarState(action)
  }


  // 넘침 처리: 도구줄(부모)이 모자라면 단계를 올리고, 그 단계를 처음 넘쳤던 너비만큼 다시 넓어지면 내린다
  const leftRef = useRef<HTMLDivElement | null>(null)
  const moreRef = useRef<HTMLDivElement | null>(null)
  const morePanelRef = useRef<HTMLDivElement | null>(null)
  // 넘침 단계는 기억에서 되살리지 않는다: 좁았던 때의 단계가 남아 상단바가 넓어진 지금도 「⋯」 로 접혀 있었다. 매번 0 단계(다 펼침)에서 시작해 지금 모자랄 때만 한 단계씩 접는다
  const [overflowLevel, setOverflowLevel] = useState(0)
  const [, setResizeTick] = useState(0)
  const needWidthRef = useRef<number[]>([])
  // 넘침 단계 · 그 단계를 처음 넘쳤던 너비(needWidth) · 검색 단추 상태가 바뀔 때마다 (칸, 종류)별로 적는다
  const needWidthKey = needWidthRef.current.join(',')
  useEffect(() => { writePaneToolbarMemory(paneId, kind, { overflowLevel, needWidth: needWidthRef.current, reader: toolbarState }) }, [paneId, kind, overflowLevel, needWidthKey, toolbarState])
  const [moreOpen, setMoreOpen] = useState<{ top: number; right: number } | null>(null)
  useLayoutEffect(() => {
    const bar = leftRef.current?.parentElement
    if (bar == null) return
    // 떠 있는 도구줄 카드는 내용 폭만큼만 차지하므로, 카드가 더 커질 수 있는 만큼(extra)까지가 쓸 수 있는 폭이다
    const extra = floatingExtraWidth(bar)
    if (bar.scrollWidth > bar.clientWidth + extra + 1 && overflowLevel < 4) {
      needWidthRef.current[overflowLevel] = bar.scrollWidth
      setOverflowLevel(overflowLevel + 1)
      return
    }
    const need = needWidthRef.current[overflowLevel - 1]
    if (overflowLevel > 0 && need !== undefined && bar.clientWidth + extra >= need) setOverflowLevel(overflowLevel - 1)
  })
  useEffect(() => {
    const bar = leftRef.current?.parentElement
    if (bar == null || typeof ResizeObserver === 'undefined') return
    const bump = () => setResizeTick((tick) => tick + 1)
    const observer = new ResizeObserver(bump)
    observer.observe(bar)
    // 떠 있는 카드는 창이 넓어져도 자기 폭이 그대로라 위 관찰이 못 알아챈다
    window.addEventListener('resize', bump)
    return () => { observer.disconnect(); window.removeEventListener('resize', bump) }
  }, [])
  useEffect(() => {
    if (moreOpen === null) return
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && (moreRef.current?.contains(event.target) || morePanelRef.current?.contains(event.target))) return
      // 「⋯」 안에서 연 다른 떠 있는 창(화면 나누기 목록 등)을 누르는 것은 닫지 않는다
      if (event.target instanceof Element && event.target.closest('.pdf-split-menu, .version-menu') !== null) return
      setMoreOpen(null)
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMoreOpen(null) }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', escape)
    }
  }, [moreOpen])
  useEffect(() => { if (overflowLevel === 0) setMoreOpen(null) }, [overflowLevel])

  const displayMode: DisplayMode = cleanView === true ? 'hide' : onlyOpenNotes === true && onOnlyOpenNotesChange !== undefined ? 'notes' : 'all'
  const changeDisplay = (next: DisplayMode) => {
    const clean = next === 'hide'
    const only = next === 'notes' || (next === 'hide' && onlyOpenNotes === true)
    if (onDisplayChange !== undefined) {
      onDisplayChange({ clean, onlyOpenNotes: only })
      return
    }
    if (clean !== (cleanView === true)) onCleanViewChange?.(clean)
    if (onOnlyOpenNotesChange !== undefined && only !== (onlyOpenNotes === true)) onOnlyOpenNotesChange(only)
  }
  const hasShowMenu = cleanView !== undefined && onCleanViewChange !== undefined
  const hasPageTools = (pageLayout !== undefined && onPageLayoutChange !== undefined) || (splitLayout !== undefined && onSplitLayoutChange !== undefined) || onEditPages !== undefined
  const layoutGroup = (
    <>
      {hasShowMenu ? (
        <>
          <DisplayMenuButton mode={displayMode} withNotes={onOnlyOpenNotesChange !== undefined} onChange={changeDisplay} buttonClassName="toolbar-tool-btn pdf-compact-tool" />
          {hasPageTools ? <span className="pane-toolbar-divider" aria-hidden="true" /> : null}
        </>
      ) : null}
      {pageLayout !== undefined && onPageLayoutChange !== undefined ? (
        <PdfPageLayoutButtons layout={pageLayout} onChange={onPageLayoutChange} buttonClassName="toolbar-tool-btn pdf-compact-tool" />
      ) : null}
      {splitLayout !== undefined && onSplitLayoutChange !== undefined ? (
        <PdfSplitPicker value={splitLayout} onChange={onSplitLayoutChange} buttonClassName="toolbar-tool-btn pdf-compact-tool" />
      ) : null}
      {onEditPages !== undefined ? (
        <button
          type="button"
          className="toolbar-tool-btn pdf-compact-tool pane-edit-pages"
          aria-label={t('쪽 편집')}
          title={t('쪽 편집')}
          onClick={onEditPages}
        >
          <EditPagesIcon size={15} />
        </button>
      ) : null}
    </>
  )
  const hasLayoutGroup = hasShowMenu || hasPageTools
  // PDF 위에 쓰는 도구: 형광펜, 박스 메모, 편집 도구(글 상자·그리기 ▾·지우개·그림 넣기·여백 필기)
  const writeGroup = kind === 'pdf' || kind === 'markdown' ? (
    <>
      {/* 형광펜은 PDF·Markdown 모두 문서 오른쪽 위의 떠 있는 형광펜 도구로(색·지우개) */}
      <HighlighterToolbarControl active={mode === 'highlight'} onActiveChange={(on) => onModeChange(on ? 'highlight' : 'text')} buttonClassName="toolbar-tool-btn pdf-compact-tool" />
      <ReaderToolbar
        state={state}
        dispatch={dispatch}
        modes={['box-memo']}
        className="pdf-inline-tools pdf-write-tools"
        toolsClassName="pdf-mode-toggle-row"
        buttonClassName="toolbar-tool-btn pdf-compact-tool"
      />
      {/* 쓰기·그리기: 글 상자 · 그리기 ▾(펜·선·화살표·네모·동그라미를 한 단추에, 마지막 것이 보임) · 지우개 */}
      <div className="reader-toolbar pdf-inline-tools pdf-write-tools pane-overlay-tools" role="group" aria-label={t('편집 도구')}>
        {(['text'] as const).map((id) => toolButton(id))}
        <div className={`pane-draw-split${drawActive ? ' pane-draw-split-on' : ''}`}>
          {toolButton(lastDraw, 'pane-draw-main')}
          <button
            type="button"
            className="toolbar-tool-btn pdf-compact-tool pane-draw-caret"
            aria-label={t('그리기 도구 고르기')}
            title={t('그리기 도구 고르기')}
            aria-haspopup="menu"
            aria-expanded={drawMenu !== null}
            onClick={(event) => {
              const rect = event.currentTarget.parentElement?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect()
              setDrawMenu(drawMenu === null ? { x: rect.left, y: rect.bottom + 6 } : null)
            }}
          >
            <PenCaretIcon size={10} />
          </button>
        </div>
        {toolButton('eraser')}
        {onInsertImages === undefined ? null : (
          <>
            <button
              type="button"
              className="toolbar-tool-btn pdf-compact-tool pane-insert-image"
              aria-label={t('그림 넣기')}
              title={t('그림 넣기')}
              onClick={(event) => {
                event.currentTarget.blur()
                imageInputRef.current?.click()
              }}
            >
              <InsertImageIcon size={17} />
            </button>
            <input
              ref={imageInputRef}
              type="file"
              hidden
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? [])
                // 같은 파일을 다시 골라도 알아차리도록 비운다
                event.currentTarget.value = ''
                if (files.length > 0) onInsertImages(files)
              }}
            />
          </>
        )}
        {onMarginWritingChange === undefined ? null : (
          <button
            type="button"
            className={`toolbar-tool-btn pdf-compact-tool pane-margin-writing${marginWriting === true ? ' toolbar-tool-btn-active tb-toggle-on' : ''}`}
            aria-label={t('여백 필기')}
            title={t('켜면 쪽 좌우 여백에도 쓰고 그립니다. 여백 필기는 앱 안에서만 보입니다.')}
            aria-pressed={marginWriting === true}
            onClick={(event) => {
              event.currentTarget.blur()
              onMarginWritingChange(marginWriting !== true)
            }}
          >
            <MarginWritingIcon size={17} />
          </button>
        )}
      </div>
      {drawMenu === null ? null : (
        <ContextMenu
          x={drawMenu.x}
          y={drawMenu.y}
          label={t('그리기')}
          autoFocus
          onClose={() => setDrawMenu(null)}
          entries={[
            { key: 'title', note: t('그리기') },
            ...DRAW_TOOLS.map((id) => {
              const info = overlayToolInfo(id)
              return { key: id, icon: info.icon(15, false), label: t(info.label), shortcut: info.shortcut, current: id === (drawActive ? overlayTool : lastDraw), onSelect: () => pickTool(id) }
            }),
          ]}
        />
      )}
    </>
  ) : null
  const docGroup = (
    <>
      {github !== undefined ? <GithubToolbarButton github={github} /> : null}
      {onOpenSources !== undefined ? (
        <button
          type="button"
          className={`toolbar-tool-btn pdf-compact-tool pane-sources${sourceCount > 0 ? ' pane-sources-has' : ''}`}
          aria-label={t('원본 출처')}
          title={t('원본 출처')}
          onClick={onOpenSources}
        >
          <SourceLinkIcon size={15} />
          {sourceCount > 0 ? <span className="pane-sources-count">{sourceCount}</span> : null}
        </button>
      ) : null}
      {onCopyFile !== undefined ? (
        <button
          type="button"
          className="toolbar-tool-btn pdf-compact-tool pane-copy-file"
          aria-label={kind === 'pdf' ? t('PDF 파일 복사') : t('파일 복사')}
          title={kind === 'pdf' ? t('PDF 파일 복사') : t('파일 복사')}
          onClick={onCopyFile}
        >
          <CopyFileIcon size={15} />
        </button>
      ) : null}
      {onPrint !== undefined ? (
        <button
          type="button"
          className="toolbar-tool-btn pdf-compact-tool pane-print"
          aria-label={t('인쇄')}
          title={`${t('인쇄')} (Ctrl+P)`}
          onClick={onPrint}
        >
          <Printer size={15} aria-hidden="true" />
        </button>
      ) : null}
    </>
  )
  const hasDocGroup = onOpenSources !== undefined || onCopyFile !== undefined || onPrint !== undefined || github !== undefined
  // 너비가 모자라면 덜 쓰는 묶음부터 「⋯」 안으로: 1 = 표시·쪽 배치·화면 나누기·쪽 편집, 2 = 출처·복사·인쇄, 3 = 형광펜·박스 메모·편집 도구, 4 = 읽기 도구(손 · 글 · 영역) — 단추가 반쯤 잘려 보이는 일이 없도록 통째로 접는다
  const inMenu = (group: 1 | 2 | 3 | 4) => overflowLevel >= group
  const readerGroup = (
    <>
      <ReaderToolbar
        state={state}
        dispatch={dispatch}
        query={kind === 'markdown' ? query : undefined}
        onQueryChange={kind === 'markdown' ? onQueryChange : undefined}
        // 형광펜은 PDF·Markdown 모두 문서 오른쪽 위의 떠 있는 형광펜 도구로(색·지우개)
        modes={['pan', 'text-select', 'region-select']}
        modeLabels={{ 'region-select': '영역 캡처' }}
        className="pdf-inline-tools"
        toolsClassName="pdf-mode-toggle-row"
        buttonClassName="toolbar-tool-btn pdf-compact-tool"
      />
    </>
  )
  // 버전 칩: 상단바의 주인 칩 바로 뒤에 놓는다(상단바 자리가 없는 시험 · 단독에서는 칸 안 도구줄 맨 앞에 그대로)
  const topBar = useContext(TopBarToolbarContext)
  const [versionHost, setVersionHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const host = topBar?.element?.parentElement?.querySelector<HTMLElement>('.topbar-version-slot') ?? null
    setVersionHost((now) => (now === host ? now : host))
  })
  const versionChip = versionLabel !== undefined && onOpenVersions !== undefined ? (
    <button
      type="button"
      className="pane-version-chip tb-ver"
      aria-label={t('버전 고르기: 지금 {label}', { label: versionLabel })}
      title={t('버전 고르기: 이 탭만 바뀝니다')}
      aria-haspopup="menu"
      onClick={(event) => onOpenVersions(event.currentTarget.getBoundingClientRect())}
    >
      <VersionStackIcon size={15} />
      <span>{versionLabel}</span>
      <PenCaretIcon size={10} className="tb-caret" />
    </button>
  ) : null

  return (
    <>
      {topBar === null ? versionChip : versionHost !== null && versionChip !== null ? createPortal(versionChip, versionHost) : null}
      <div className="pane-toolbar-left" ref={leftRef}>
        {markdownEdit === undefined ? null : <MarkdownModeSwitch mode={markdownEdit.mode} onChange={markdownEdit.onChange} editAllowed={markdownEdit.editAllowed} onAllowEdit={markdownEdit.onAllowEdit} />}
        {markdownEdit !== undefined && !editing ? <span className="pane-toolbar-divider" aria-hidden="true" /> : null}
        {inMenu(4) || editing ? null : readerGroup}
        {writeGroup !== null && !inMenu(3) && !inMenu(4) && !editing ? (
          <>
            {/* PDF 위에 쓰는 도구(박스 메모·편집)는 읽기 도구와 떼어 둔다 */}
            <span className="pane-toolbar-divider" aria-hidden="true" />
            {writeGroup}
          </>
        ) : null}
      </div>
      <div className="pane-toolbar-right">
        {hasLayoutGroup && !inMenu(1) && !editing ? (
          <>
            {layoutGroup}
            {hasDocGroup && !inMenu(2) ? <span className="pane-toolbar-divider" aria-hidden="true" /> : null}
          </>
        ) : null}
        {hasDocGroup && !inMenu(2) ? docGroup : null}
        {overflowLevel > 0 ? (
          <div className="pane-toolbar-more" ref={moreRef}>
            <button
              type="button"
              className={`toolbar-tool-btn pdf-compact-tool${moreOpen !== null ? ' toolbar-tool-btn-active' : ''}`}
              aria-label={t('도구 더 보기')}
              title={t('도구 더 보기')}
              aria-haspopup="menu"
              aria-expanded={moreOpen !== null}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setMoreOpen((shown) => (shown !== null ? null : { top: rect.bottom + 6, right: Math.max(window.innerWidth - rect.right, 8) }))
              }}
            >
              <DotsThree size={16} weight="bold" aria-hidden="true" />
            </button>
            {moreOpen !== null ? createPortal(
              <div ref={morePanelRef} className="pane-toolbar-more-panel pane-doc" role="menu" aria-label={t('도구 더 보기')} style={{ top: moreOpen.top, right: moreOpen.right }}>
                {inMenu(4) && !editing ? <div className="pane-toolbar-more-row">{readerGroup}</div> : null}
                {writeGroup !== null && inMenu(3) && !editing ? <div className="pane-toolbar-more-row">{writeGroup}</div> : null}
                {hasDocGroup && inMenu(2) ? <div className="pane-toolbar-more-row">{docGroup}</div> : null}
                {hasLayoutGroup && inMenu(1) && !editing ? <div className="pane-toolbar-more-row">{layoutGroup}</div> : null}
              </div>,
              document.body,
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  )
}

/** 문서 도구줄의 GitHub 단추: 받을 커밋 수를 배지로, 누르면 아래로 작은 메뉴 */
function GithubToolbarButton({ github }: { readonly github: NonNullable<PaneToolbarProps['github']> }) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  useEffect(() => {
    if (!open) return undefined
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect !== undefined) setPlace({ left: Math.max(8, rect.right - 232), top: rect.bottom + 6 })
    const close = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (target?.closest('.pane-github-menu') == null && !buttonRef.current?.contains(target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', escape)
    }
  }, [open])
  const run = (action: 'fetch' | 'pull' | 'versions' | 'open') => () => {
    setOpen(false)
    github.onAction(action)
  }
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`toolbar-tool-btn pdf-compact-tool pane-github${github.behind > 0 ? ' pane-github-behind' : ''}`}
        aria-label={github.behind > 0 ? t('GitHub: 받을 변경 {count}개', { count: github.behind }) : t('GitHub')}
        title={t('GitHub · {name}', { name: github.name })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <GithubLogo size={15} aria-hidden="true" />
        {github.behind > 0 ? <span className="pane-sources-count">{github.behind}</span> : null}
      </button>
      {open && place !== null ? createPortal(
        <div className="pane-github-menu" role="menu" aria-label={t('GitHub')} style={{ left: place.left, top: place.top }}>
          <button type="button" role="menuitem" onClick={run('fetch')}><ArrowsClockwise size={15} aria-hidden="true" /><span>{t('새 소식 확인')}</span></button>
          <button type="button" role="menuitem" onClick={run('pull')}><DownloadSimple size={15} aria-hidden="true" /><span>{github.behind > 0 ? t('최신으로 받기 ({count})', { count: github.behind }) : t('최신으로 받기')}</span></button>
          <button type="button" role="menuitem" onClick={run('versions')}><ClockCounterClockwise size={15} aria-hidden="true" /><span>{t('버전 보기')}</span></button>
          <div className="pane-github-sep" role="separator" />
          <button type="button" role="menuitem" onClick={run('open')}><ArrowSquareOut size={15} aria-hidden="true" /><span>{t('GitHub에서 열기')}</span></button>
        </div>,
        document.body,
      ) : null}
    </>
  )
}
