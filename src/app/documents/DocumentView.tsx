import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react'
import { PaneShell } from '../workspace/PaneShell'
import { documentFormatOf } from '../../core/documentFormat'
import { PaneToolbar, useOverlayToolShortcuts, type PdfToolMode } from '../workspace/PaneToolbar'
import { TopBarToolbar, useHasTopBarSlot } from '../topBarToolbar'
import { PdfSearchPanel } from './PdfSearchPanel'
import { clampZoom, stepZoom } from '../../core/pdfZoom'
import { peekInitialZoom } from '../workspace/pendingViewState'
import { usePdfSearch } from './usePdfSearch'
import { PdfBottomBar } from './PdfBottomBar'
import { PdfViewMenu } from './PdfViewMenu'
import { publishMarkdownSection } from './viewStateStore'
import { createPortal } from 'react-dom'
import { loadPdfImageUrl } from '../../bridge/pdfImages'
import { MarkdownPane, type MarkdownSelectionTranslation } from './MarkdownPane'
import { hasMarkdownEditRequest, takeMarkdownEditRequest } from './markdownEdit/pendingEdit'
import { useViewToggleKey } from './markdownEdit/useViewToggleKey'
import { effectiveMarkdownMode } from '../../core/markdownEditPermission'
import { isEditableMarkdownPath, toggledMarkdownMode, type MarkdownViewMode } from '../../core/markdownEditMode'
import { getAppPrefs, setAppPref } from '../appPrefs'
import { MarkdownSearchPanel, type MarkdownSearchHit } from './MarkdownSearchPanel'
import { PdfPane, pageFitZoom, pageHeightFitZoom } from '../../pdf/PdfPane'
import { publishPdfViewport } from '../../pdf/pdfViewportStore'
import { PAGE_GAP, type VisibleRegion } from '../../pdf/pageLayout'
import type { AiPointer } from '../../pdf/AiPointerLayer'
import type { PdfSelectionTranslation } from '../../pdf/SelectionActions'
import type { PaneId, Tab, TabsState } from '../workspace/tabs'
import type { PdfDocMeta } from '../../bridge/pdf'
import type { PdfSearchOptions } from '../../core/pdfSearch'
import type { Anchor } from '../../core/anchor'
import type { NavLocation } from '../../core/navigationHistory'
import type { PdfExcerptSelection } from '../../core/pdfExcerpt'
import type { MarkdownExcerptDragPayload, MarkdownSourceJumpRequest } from '../../core/markdownExcerpt'
import type { MarkdownThemeId } from '../../core/markdownTheme'
import type { VisiblePdfSourceReference, VisibleSourceReference } from '../../core/workspaceSources'
import { marginFractionOf } from '../../core/marginWriting'
import { nextRotation, spreadColumns, type PdfRotation, type PdfViewPrefs } from '../../core/pdfViewPrefs'
import { parseGoto, resolveGoto } from '../../core/pdfGoto'
import { buildAnchor } from '../../core/anchor'
import { pageTextIndex, pdfOutline } from '../../bridge/pdf'
import { announceAction } from '../actionFeedback'
import { isRedaction } from '../../core/pdfOverlays'
import { redactedMarkdownHtml } from './markdownRedact'
import { markdownSessionText } from './markdownEdit/editSessions'
import { usePointSignalReceiver } from '../workspace/workspaceContext'
import { errorText } from '../../core/errorText'
import { CrossRefPreview } from './CrossRefPreview'
import type { PdfBookmark } from '../../core/pdfBookmarks'
import type { PdfPinPatch } from './usePdfBookmarks'
import { dividerStyle, startDividerDrag } from './splitDivider'
import { closeSplitCell, evenFractions, moveSplitBoundary, pdfSplitLayout, splitDividers, type PdfSplitLayoutId } from '../../core/pdfSplit'
import { X } from '@phosphor-icons/react'
import type { GotoHit } from '../../core/pdfGoto'
import { t } from '../../i18n'
import '../../ui/pdf-followup.css'
import '../../ui/pdf-split.css'

type PdfPaneProps = ComponentProps<typeof PdfPane>
type MarkdownPaneProps = ComponentProps<typeof MarkdownPane>

type ZoomState = { readonly fit: 'width' | 'page' | 'height' | null; readonly actual: number }
type Viewport = { readonly width: number; readonly height: number }

/** 화면 나누기 칸 하나가 보는 자리. 칸마다 쪽·배율이 따로다 */
interface SplitView {
  readonly page: number
  readonly request: { readonly page: number; readonly nonce: number }
  readonly viewport: Viewport
  readonly zoom: ZoomState
}

/** 한 PDF 의 화면 나누기 상태. 탭을 오가도 PDF 마다 기억한다 */
interface SplitState {
  readonly layout: PdfSplitLayoutId
  readonly cols: readonly number[]
  readonly rows: readonly number[]
  readonly views: readonly SplitView[]
  /** 위·아래 막대가 다루는 칸 */
  readonly focused: number
}

/** 칸은 많아야 넷 */
const MAX_SPLIT_CELLS = 4

const reportPrintFailure = (cause: unknown) => announceAction(t('인쇄하지 못했습니다: {error}', { error: errorText(cause) }))

function singleSplit(page: number, zoom: ZoomState = { fit: 'width', actual: 100 }): SplitState {
  return {
    layout: 'single',
    cols: [1],
    rows: [1],
    views: [{ page, request: { page, nonce: 0 }, viewport: { width: 0, height: 0 }, zoom }],
    focused: 0,
  }
}

function withView(state: SplitState, index: number, change: (view: SplitView) => SplitView): SplitState {
  const current = state.views[index]
  if (current === undefined) return state
  const next = change(current)
  return next === current ? state : { ...state, views: state.views.map((view, at) => (at === index ? next : view)) }
}

/** 이 패널이 지금 보여 주는 PDF 와 쪽. App 이 사이드바·기록·출처 표시에 쓴다. */
// 인쇄 창과 Markdown 편집기(Tiptap)는 열 때만 불러온다
const PdfPrintDialog = lazy(() => import('./PdfPrintDialog').then((m) => ({ default: m.PdfPrintDialog })))
const MarkdownEditPane = lazy(() => import('./markdownEdit/MarkdownEditPane').then((m) => ({ default: m.MarkdownEditPane })))

export interface DocumentViewState {
  docId: string
  page: number
}

/** 다른 곳(사이드바 목차, 출처 이동)에서 이 패널의 쪽을 바꾸는 손잡이 */
export interface DocumentViewController {
  docId: string | null
  requestPage: (page: number) => void
  /** 지금 칸의 배율(문서를 다른 창으로 떼어 낼 때 따라가게) */
  getZoom?: () => ZoomState | null
}

export interface DocumentViewProps {
  paneId: PaneId
  state: TabsState
  tab: Tab
  meta: PdfDocMeta | null
  fullscreen: boolean
  onToggleFullscreen: () => void
  /** 다른 문서의 특정 쪽으로 갈 때 App 이 맡겨 둔 쪽. 이 문서 것이면 꺼내 쓴다 */
  pendingPageRef: MutableRefObject<NavLocation | null>
  readingPositions: Readonly<Record<string, number>>
  recordReadingPosition: (docId: string, page: number) => void
  onViewChange: (pane: PaneId, view: DocumentViewState | null) => void
  controllersRef: MutableRefObject<Partial<Record<PaneId, DocumentViewController>>>
  /** 이 패널이 마지막으로 만진 문서 패널인가. Ctrl+F 같은 단축키를 받는다 */
  shortcutTarget: boolean
  /** 지금 만지는 칸이 이 칸인가. 한 글자 도구 단축키(T · P · L …)는 이 칸을 만지고 있을 때만 받는다(노트 칸을 만지는 중에는 노트 서식줄이 보이므로) */
  paneActive?: boolean
  /** 왼쪽 바의 PDF 검색 칸(「PDF 검색」 보기일 때). 검색 칸과 결과를 여기에 그린다 */
  searchSlot?: HTMLElement | null
  jumpToPage: (page: number) => void
  canGoBack: boolean
  canGoForward: boolean
  onBack: () => void
  onForward: () => void
  /** 책갈피 핀(모든 PDF 것. 이 문서 것만 골라 칸마다 스크롤 막대 옆에 꽂는다) */
  pins: readonly PdfBookmark[]
  onAddPin: (docId: string, page: number, y: number, title: string) => string
  onUpdatePin: (id: string, patch: PdfPinPatch) => void
  /** 핀을 꾹 눌러 끌어 다른 자리로 옮겼다 */
  onMovePin?: (id: string, page: number, y: number) => string
  onRemovePin: (id: string) => void
  /** 이 PDF 맨 아래에 「쪽 추가」를 보일 수 있는가(쪽 편집을 저장할 수 있는 PDF) */
  canAddPdfPage?: (docId: string) => boolean
  /** 마지막 쪽 뒤에 빈 쪽 하나를 덧붙여 저장한다 */
  onAddPdfPage?: (docId: string) => Promise<void>
  pdfViewPrefs: PdfViewPrefs
  onPdfViewPrefsChange: (prefs: PdfViewPrefs) => void
  rotations: Readonly<Record<string, PdfRotation>>
  onRotationsChange: (update: (current: Readonly<Record<string, PdfRotation>>) => Readonly<Record<string, PdfRotation>>) => void
  draftHighlight: Anchor | null
  /** AI 가 가리킨 자리(저장되지 않는 임시 표시). 선택(draftHighlight)과 따로 그린다 */
  aiPointer?: AiPointer | null
  onAiPointerDismiss?: () => void
  onAnchorCreated: (anchor: Anchor | null) => void
  sourceHighlights: readonly VisibleSourceReference[]
  persistentHighlights: PdfPaneProps['persistentHighlights']
  onPersistentHighlightCreated: PdfPaneProps['onPersistentHighlightCreated']
  onPersistentHighlightRemoved: PdfPaneProps['onPersistentHighlightRemoved']
  onPersistentHighlightUpdated: PdfPaneProps['onPersistentHighlightUpdated']
  onPersistentHighlightsPatched?: PdfPaneProps['onPersistentHighlightsPatched']
  flashHighlightId: string | null
  onSendToCanvas?: (selection: PdfExcerptSelection) => void
  onCopyWithSource?: (selection: PdfExcerptSelection) => void
  onSearchDocuments?: (selection: PdfExcerptSelection) => void
  onTranslateSelection?: (selection: PdfExcerptSelection) => Promise<PdfSelectionTranslation | null>
  onSendTranslatedSelection?: (selection: PdfExcerptSelection, translated: PdfSelectionTranslation) => void
  onExternalLink: (url: string) => void
  onNavigateBack: () => void
  onNavigateForward: () => void
  // Markdown
  markdownSource: string | undefined
  markdownSourceFileId: string
  /** 이 Markdown 을 IWAE 에서 고쳐도 되는가. 빼면 안 된 것으로 본다(IWAE 에서 만들지 않은 파일은 읽기만 된다) */
  markdownEditAllowed?: boolean
  /** 「편집 허용」(또는 Ctrl+E)으로 이 파일을 고쳐도 된다고 했다(Vault 경로). 앱이 Vault 에 적어 둔다 */
  onAllowMarkdownEdit?: (path: string) => void
  /** Vault 폴더(Markdown 그림 경로의 기준) */
  vaultRoot?: string
  /** Markdown 안의 다른 문서 링크를 눌렀다(Vault 경로) */
  onOpenMarkdownPath?: (path: string, anchor: string | null) => void
  /** 「편집」 · 「원문」 · 「나란히」가 문서를 저장했다(앱이 아는 글과 검색 글을 맞춘다) */
  onMarkdownSaved?: (path: string, text: string) => void
  markdownTheme: MarkdownThemeId
  onTranslateMarkdownSelection?: (text: string) => Promise<MarkdownSelectionTranslation | null>
  /** Markdown 에서 고른 글자로 문서 검색 */
  onSearchDocumentsText?: (text: string) => void
  onSendTranslatedMarkdownSelection?: (payload: MarkdownExcerptDragPayload, translated: MarkdownSelectionTranslation) => void
  markdownHighlights: MarkdownPaneProps['persistentHighlights']
  onMarkdownHighlightCreated: MarkdownPaneProps['onPersistentHighlightCreated']
  onMarkdownHighlightRemoved: MarkdownPaneProps['onPersistentHighlightRemoved']
  markdownJumpRequest: MarkdownSourceJumpRequest | null
  onMarkdownJumpHandled: () => void
  placeholder: string
  /** 탭 바로 아래 도구줄 가운데에 보일 문서 이름 전체와, 그 옆의 보조 이름(원래 제목·파일 이름) */
  fullTitle: string
  /** 이 문서의 원본 출처 수와 창 열기(PDF 도구줄의 링크 단추) */
  sourceCount?: number
  onOpenSources?: () => void
  /** GitHub 와 이어진 폴더 안의 Markdown 이면 도구줄에 GitHub 단추 */
  github?: { readonly name: string; readonly behind: number; readonly onAction: (action: 'fetch' | 'pull' | 'versions' | 'open') => void }
  /** PDF 파일 복사(클립보드) */
  onCopyFile?: () => void
  /** 이 PDF 의 쪽 편집(쪽 미리보기로 순서·끼워 넣기·빼기)을 연다 */
  onEditPages?: (docId: string) => void
  /** 이 PDF 위 편집(글 상자·선)과 변경 */
  overlays?: readonly import('../../core/pdfOverlays').PdfOverlay[]
  onOverlayAdd?: (docId: string, overlay: import('../../core/pdfOverlays').PdfOverlay) => void
  onOverlayUpdate?: (docId: string, id: string, patch: import('../../core/pdfOverlays').OverlayPatch) => void
  onOverlayRemove?: (docId: string, id: string) => void
  /** 판 묶음의 문서면 지금 판 이름과 판 고르기 열기(이 탭만 바뀜) */
  versionLabel?: string
  onOpenVersions?: (anchor: DOMRect) => void
  subtitle?: string
}

/**
 * 한 패널의 PDF/Markdown 보기. 배율·쪽·검색·도구 모드는 패널마다 따로 갖는다 —
 * 양쪽에 PDF 를 하나씩 띄워 판본을 견줄 때 한쪽 배율이 다른 쪽을 따라가면 안 된다.
 * 형광펜·책갈피·출처처럼 문서에 붙는 것은 App 이 한 벌로 갖고 내려준다.
 */
export function DocumentView(props: DocumentViewProps) {
  const { paneId, tab, meta, pendingPageRef, readingPositions, recordReadingPosition, onViewChange, controllersRef } = props
  const readingPositionsRef = useRef(readingPositions)
  readingPositionsRef.current = readingPositions
  /** 문서를 처음 보일 쪽: 맡겨 둔 쪽(검색 결과·출처) → 마지막으로 읽던 쪽 → 1쪽 */
  const startPage = (id: string | null) => {
    if (id === null) return 1
    const pending = pendingPageRef.current
    return pending !== null && pending.docId === id ? pending.page : readingPositionsRef.current[id] ?? 1
  }
  const docId = meta?.docId ?? null
  const docIdRef = useRef(docId)
  docIdRef.current = docId
  // 화면 나누기 상태는 PDF 마다 둔다. 처음 여는 PDF 는 한 화면, 시작 쪽에서 출발한다.
  // 처음 그릴 때는 PdfPane 이 초기 요청 쪽으로 스스로 옮겨 간다. 따로 점프를 걸지 않는다.
  const [splits, setSplits] = useState<Readonly<Record<string, SplitState>>>({})
  // startPage 는 ref 만 읽는다
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fallbackSplit = useMemo(() => singleSplit(startPage(docId), peekInitialZoom(docId) ?? undefined), [docId])
  const split = (docId === null ? undefined : splits[docId]) ?? fallbackSplit
  const splitRef = useRef(split)
  splitRef.current = split
  const changeSplit = useCallback((change: (state: SplitState) => SplitState) => {
    const id = docIdRef.current
    if (id === null) return
    setSplits((current) => {
      const base = current[id] ?? splitRef.current
      const next = change(base)
      return next === base && current[id] !== undefined ? current : { ...current, [id]: next }
    })
  }, [])
  const splitLayout = pdfSplitLayout(split.layout)
  const focused = Math.min(split.focused, split.views.length - 1)
  const focusedRef = useRef(focused)
  focusedRef.current = focused
  const view = split.views[focused]!
  const page = view.page

  // 배율은 PDF 실제 크기 기준이다: 100% = 종이 크기 그대로(1pt = 96/72 CSS px, 가장 넓은 쪽 기준).
  // 폭 맞춤·쪽 맞춤은 창 크기가 바뀌어도 계속 맞도록 '맞춤' 상태로 따로 둔다. 칸마다 창 크기가 달라 칸마다 셈한다.
  const referenceWidthPx = useMemo(
    () => Math.max(1, ...(meta?.pageSizes ?? []).map(([width]) => width)) * (96 / 72),
    [meta],
  )
  const zoomFor = (target: SplitView) => {
    // PdfPane 이 폭 맞춤에 쓰는 폭(칸 폭 그대로)과 같아야 100% 가 실제 크기가 된다
    const fittedWidth = target.viewport.width
    // PdfPane 의 배율(폭 맞춤 = 100) 1 이 실제 크기 배율로 얼마인가
    // 여백 필기: 폭 맞춤(100)은 쪽 + 좌우 여백이 창 폭에 들어가게 맞춘 것이라 쪽 폭은 그만큼 줄어든다
    const marginFraction = marginFractionOf(props.pdfViewPrefs.marginWriting === true && (props.rotations[docId ?? ''] ?? 0) === 0)
    const columns = spreadColumns(props.pdfViewPrefs.spread)
    // 100% 일 때 한 줄의 폭: 두·세 장은 쪽마다 실제 크기이고 쪽 사이 간격이 더해진다
    const rowWidthAtActual = referenceWidthPx * (columns + 2 * marginFraction) + PAGE_GAP * (columns - 1)
    const zoomScale = fittedWidth > 0 && meta !== null ? fittedWidth / rowWidthAtActual : 0
    const paneZoom = (() => {
      if (zoomScale <= 0 || target.zoom.fit === 'width') return 100
      if (target.zoom.fit === 'page' || target.zoom.fit === 'height') {
        const pageSize = meta?.pageSizes[target.page - 1] ?? meta?.pageSizes[0]
        if (pageSize === undefined) return 100
        // 두·세 장 보기면 한 줄(쪽 여러 장)을 창에 맞춘다
        const size = [pageSize[0] * (spreadColumns(props.pdfViewPrefs.spread) + 2 * marginFraction), pageSize[1]] as const
        return target.zoom.fit === 'page' ? pageFitZoom(size, target.viewport) : pageHeightFitZoom(size, target.viewport)
      }
      return target.zoom.actual / zoomScale
    })()
    return { zoomScale, paneZoom, zoom: zoomScale > 0 ? Math.round(paneZoom * zoomScale) : 100 }
  }
  const zoomForRef = useRef(zoomFor)
  zoomForRef.current = zoomFor
  const { zoom } = zoomFor(view)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const setFocusedZoom = useCallback((zoomState: ZoomState | ((current: ZoomState) => ZoomState)) => {
    changeSplit((state) => withView(state, Math.min(state.focused, state.views.length - 1), (target) => ({
      ...target,
      zoom: typeof zoomState === 'function' ? zoomState(target.zoom) : zoomState,
    })))
  }, [changeSplit])
  const setZoom = useCallback((next: number | ((current: number) => number)) => {
    const value = typeof next === 'function' ? next(zoomRef.current) : next
    setFocusedZoom({ fit: null, actual: clampZoom(value) })
  }, [setFocusedZoom])
  const fitWidth = useCallback(() => setFocusedZoom((current) => ({ ...current, fit: 'width' })), [setFocusedZoom])

  /** 칸마다 한 번 만들어 두는 손잡이(PdfPane 의 효과가 매번 다시 돌지 않게) */
  const cellHandlers = useMemo(() => Array.from({ length: MAX_SPLIT_CELLS }, (_, index) => ({
    onPageChange: (next: number) => changeSplit((state) => withView(state, index, (target) => (target.page === next ? target : { ...target, page: next }))),
    onViewportChange: (next: Viewport) => changeSplit((state) => withView(state, index, (target) => (
      target.viewport.width === next.width && target.viewport.height === next.height ? target : { ...target, viewport: next }
    ))),
    onZoomChange: (value: number) => changeSplit((state) => withView(state, index, (target) => {
      const scale = zoomForRef.current(target).zoomScale
      return { ...target, zoom: { fit: null, actual: clampZoom(scale > 0 ? value * scale : value) } }
    })),
    onFocus: () => changeSplit((state) => (state.focused === index || index >= state.views.length ? state : { ...state, focused: index })),
  })), [changeSplit])

  /** 화면 나누기 배치를 바꾼다. 새 칸은 지금 고른 칸과 같은 쪽·배율에서 출발한다 */
  const setSplitLayout = useCallback((id: PdfSplitLayoutId) => {
    changeSplit((state) => {
      if (state.layout === id) return state
      const layout = pdfSplitLayout(id)
      const base = state.views[Math.min(state.focused, state.views.length - 1)]!
      const views = layout.cells.map((_, index) => state.views[index]
        ?? { ...base, request: { page: base.page, nonce: 0 }, viewport: { width: 0, height: 0 } })
      return {
        layout: id,
        cols: state.cols.length === layout.cols ? state.cols : evenFractions(layout.cols),
        rows: state.rows.length === layout.rows ? state.rows : evenFractions(layout.rows),
        views,
        focused: Math.min(state.focused, views.length - 1),
      }
    })
  }, [changeSplit])

  /** 칸 하나 닫기(X): 남은 칸에 맞는 배치로 바꾸고, 남은 칸은 보던 쪽을 그대로 연다 */
  const closeSplitCellAt = useCallback((index: number) => {
    changeSplit((state) => {
      if (state.views.length <= 1) return state
      const { layout: nextId, keep } = closeSplitCell(state.layout, index)
      const layout = pdfSplitLayout(nextId)
      const nonce = Date.now()
      const views = keep.map((old) => {
        const target = state.views[old]!
        return { ...target, request: { page: target.page, nonce } }
      })
      const focusedOld = Math.min(state.focused, state.views.length - 1)
      const focusedNew = Math.max(keep.indexOf(focusedOld), 0)
      return { layout: nextId, cols: evenFractions(layout.cols), rows: evenFractions(layout.rows), views, focused: focusedNew }
    })
  }, [changeSplit])

  // 칸 사이 구분선을 끌어 칸 크기를 바꾼다
  const splitRootRef = useRef<HTMLDivElement>(null)
  const dragDivider = (axis: 'col' | 'row', boundary: number) => (event: ReactPointerEvent<HTMLDivElement>) => {
    startDividerDrag(event, axis, () => splitRootRef.current?.getBoundingClientRect(), (at) => {
      changeSplit((state) => (axis === 'col'
        ? { ...state, cols: moveSplitBoundary(state.cols, boundary, at) }
        : { ...state, rows: moveSplitBoundary(state.rows, boundary, at) }))
    })
  }
  // 검색어는 PDF 마다 둔다: 다른 탭으로 따라가지 않고, 돌아오면 그대로 있다
  const [pdfQueries, setPdfQueries] = useState<Readonly<Record<string, string>>>({})
  const pdfQuery = docId === null ? '' : pdfQueries[docId] ?? ''
  const [searchJumpNonce, setSearchJumpNonce] = useState(0)
  // 결과 자리로 옮기는 것은 사람이 검색어를 바꾸거나 결과를 골랐을 때만. 문서를 바꾸거나 쪽 편집으로 내용이 바뀌면 다시 끈다
  const searchKey = meta === null ? null : `${meta.docId}:${meta.sha256}`
  const [searchJump, setSearchJump] = useState<{ readonly key: string | null; readonly armed: boolean }>({ key: searchKey, armed: false })
  if (searchJump.key !== searchKey) setSearchJump({ key: searchKey, armed: false })
  const armSearchJump = () => setSearchJump({ key: searchKey, armed: true })
  const setPdfQuery = (query: string) => {
    const id = docIdRef.current
    if (id === null) return
    armSearchJump()
    setPdfQueries((current) => ({ ...current, [id]: query }))
  }
  // 검색어는 Markdown 문서마다 둔다(PDF 와 같다)
  const [markdownQueries, setMarkdownQueries] = useState<Readonly<Record<string, string>>>({})
  const markdownQuery = markdownQueries[tab.id] ?? ''
  const setMarkdownQuery = useCallback((query: string) => setMarkdownQueries((current) => ({ ...current, [tab.id]: query })), [tab.id])
  const [toolMode, setToolModeState] = useState<PdfToolMode>('text')
  // 표시를 숨긴 채 그리는 도구를 켜면 그린 것이 보이지 않는다: 표시를 도로 보이고 알린다
  const viewPrefsRef = useRef({ prefs: props.pdfViewPrefs, onChange: props.onPdfViewPrefsChange })
  viewPrefsRef.current = { prefs: props.pdfViewPrefs, onChange: props.onPdfViewPrefsChange }
  const setToolMode = useCallback((mode: PdfToolMode) => {
    setToolModeState(mode)
    const { prefs, onChange } = viewPrefsRef.current
    if (prefs.clean !== true || !(mode === 'edit' || mode === 'highlight' || mode === 'box' || mode === 'lasso')) return
    onChange({ ...prefs, clean: false })
    announceAction(t('숨긴 표시를 다시 보입니다'))
  }, [])
  // Markdown 보기 방식(탭마다): 읽기가 기본. .md 만 고칠 수 있고 텍스트 · HTML · XML 은 읽기 전용이다
  const [viewModes, setViewModes] = useState<Readonly<Record<string, MarkdownViewMode>>>({})
  const [freshPath, setFreshPath] = useState<string | null>(null)
  const markdownEditable = tab.kind === 'markdown' && isEditableMarkdownPath(tab.id) && props.vaultRoot !== undefined
  // 새로 만든 문서는 열자마자 「편집」으로 연다(아래 효과가 요청을 꺼내 기억한다. 그 전 첫 그림부터 편집으로 그린다)
  // 허락 안 된(가져온) 파일은 어디서 부탁받든 읽기로 그린다(저장해 둔 방식이나 편집 요청이 남아 있어도)
  const editAllowed = props.markdownEditAllowed === true
  const viewMode: MarkdownViewMode = !markdownEditable ? 'read' : effectiveMarkdownMode(viewModes[tab.id] ?? (hasMarkdownEditRequest(tab.id) ? 'wysiwyg' : 'read'), editAllowed)
  const onAllowMarkdownEdit = props.onAllowMarkdownEdit
  const setViewMode = useCallback((mode: MarkdownViewMode) => {
    // 고치는 방식으로 바꾸는 것은 사람이 한 일(「편집 허용」 · Ctrl+E)이므로 허락도 같이 적는다
    if (mode !== 'read' && !editAllowed) onAllowMarkdownEdit?.(tab.id)
    setViewModes((current) => ({ ...current, [tab.id]: mode }))
    if (mode !== 'read') {
      setAppPref('markdownEditMode', mode)
      setToolMode('text')
    }
  }, [editAllowed, onAllowMarkdownEdit, tab.id])
  useEffect(() => {
    if (!markdownEditable || !takeMarkdownEditRequest(tab.id)) return
    // 허락 안 된 파일의 편집 요청은 버린다(나중에 허락돼도 갑자기 편집으로 뛰지 않게)
    if (!editAllowed) return
    setViewModes((current) => (current[tab.id] === undefined ? { ...current, [tab.id]: 'wysiwyg' } : current))
    setFreshPath(tab.id)
  }, [editAllowed, markdownEditable, tab.id])
  // 이 문서의 어느 자리로 가라는 부탁(출처·링크·메모)은 읽기 화면이 받는다: 고치는 중이면 읽기로 바꾼다.
  // 쓰던 글은 편집 세션이 쥐고 저장하므로 사라지지 않는다
  const showReadView = () => setViewModes((current) => ({ ...current, [tab.id]: 'read' }))
  const jumpWaiting = tab.kind === 'markdown' && props.markdownJumpRequest?.path === tab.id
  useEffect(() => {
    if (jumpWaiting && viewMode !== 'read') showReadView()
    // showReadView 는 tab.id 만 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpWaiting, props.markdownJumpRequest, viewMode, tab.id])
  usePointSignalReceiver((signal) => {
    if (viewMode === 'read' || signal.target.kind !== 'memo') return false
    const memoId = signal.target.memoId
    if (!props.persistentHighlights?.some((item) => item.id === memoId && item.anchor.docId === tab.id)) return false
    // 읽기 화면이 뜨면 남아 있는 신호를 받아 그 자리로 간다
    showReadView()
    return true
  }, tab.id)
  // Ctrl+E: 읽기 ↔ 마지막으로 쓴 고치는 방식(마지막으로 만진 문서 칸에서). 허락 안 된 파일은 「편집 허용」을 누른 것과 같다
  useViewToggleKey(props.shortcutTarget && props.paneActive !== false && markdownEditable, () => setViewMode(editAllowed ? toggledMarkdownMode(viewMode, getAppPrefs().markdownEditMode) : 'wysiwyg'))
  // PDF 도구 창의 「가리기 도구 켜기」: 이 문서 칸을 편집 모드로
  useEffect(() => {
    const start = (event: Event) => {
      const target = (event as CustomEvent<{ docId?: string }>).detail?.docId
      if (target !== undefined && target === docId) setToolMode('edit')
    }
    window.addEventListener('iwae:start-overlay-edit', start)
    return () => window.removeEventListener('iwae:start-overlay-edit', start)
  }, [docId])
  // Markdown 화면 나누기(같은 문서를 칸마다 따로 스크롤). 첫 칸이 주 칸이다
  const [markdownSplit, setMarkdownSplitState] = useState<PdfSplitLayoutId>('single')
  const [markdownFractions, setMarkdownFractions] = useState({ cols: [1], rows: [1] })
  const setMarkdownSplit = useCallback((id: PdfSplitLayoutId) => {
    const layout = pdfSplitLayout(id)
    setMarkdownSplitState(id)
    setMarkdownFractions({ cols: evenFractions(layout.cols), rows: evenFractions(layout.rows) })
  }, [])
  const markdownSplitRef = useRef<HTMLDivElement | null>(null)
  const dragMarkdownDivider = (axis: 'col' | 'row', boundary: number) => (event: ReactPointerEvent<HTMLDivElement>) => {
    startDividerDrag(event, axis, () => markdownSplitRef.current?.getBoundingClientRect(), (at) => {
      setMarkdownFractions((current) => axis === 'col'
        ? { ...current, cols: moveSplitBoundary(current.cols, boundary, at) }
        : { ...current, rows: moveSplitBoundary(current.rows, boundary, at) })
    })
  }
  const [printOpen, setPrintOpen] = useState(false)
  const [searchOptions, setSearchOptions] = useState<PdfSearchOptions>({ caseSensitive: false, wholeWord: false })

  const search = usePdfSearch({
    docId,
    pageCount: meta?.pageCount ?? 0,
    query: pdfQuery,
    contentKey: meta?.sha256,
    options: searchOptions,
    // 지금 보는 쪽부터 찾아 가고, 끝까지 가면 앞으로 돌아온다
    startPage: Math.max(page - 1, 0),
  })
  const activeSearchMatch = search.activeIndex < 0 ? undefined : search.matches[search.activeIndex]
  /** 사람이 결과를 옮기는 동작: 옮기기를 켜고 같은 자리라도 다시 가게 한다 */
  const jumpToSearchResult = () => {
    armSearchJump()
    setSearchJumpNonce((value) => value + 1)
  }
  const panelSearch: typeof search = {
    ...search,
    next: () => { jumpToSearchResult(); search.next() },
    previous: () => { jumpToSearchResult(); search.previous() },
  }
  // 왼쪽 바 검색 결과를 절별로 묶을 목차(검색 칸을 붙였을 때만 읽는다)
  const searchDocked = props.searchSlot != null
  const [searchOutline, setSearchOutline] = useState<Awaited<ReturnType<typeof pdfOutline>>>([])
  useEffect(() => {
    setSearchOutline([])
    if (docId === null || !searchDocked) return
    let alive = true
    pdfOutline(docId).then((outline) => { if (alive) setSearchOutline(outline) }).catch(() => { /* 목차 없이 쪽만 보인다 */ })
    return () => { alive = false }
  }, [docId, searchDocked])

  /** 위·아래 막대, 사이드바, 검색이 옮기는 것은 고른 칸이다 */
  const requestPage = useCallback((next: number) => {
    changeSplit((state) => withView(state, Math.min(state.focused, state.views.length - 1), (target) => ({
      ...target,
      page: next,
      request: { page: next, nonce: target.request.nonce + 1 },
    })))
  }, [changeSplit])

  // 같은 패널에서 다른 문서로 바뀌면 그 문서의 시작 쪽으로 간다. 전에 보던 PDF 면 나눠 둔 화면·쪽을 그대로 되살린다.
  const previousDocId = useRef<string | null>(docId)
  useEffect(() => {
    const changed = previousDocId.current !== docId
    previousDocId.current = docId
    const remembered = docId !== null && splits[docId] !== undefined
    if (docId !== null && pendingPageRef.current?.docId === docId) {
      const next = startPage(docId)
      pendingPageRef.current = null
      if (!changed) return
      if (!remembered && peekInitialZoom(docId) === null) fitWidth()
      requestPage(next)
      return
    }
    if (!changed || docId === null || remembered) return
    // 다른 창에서 돌아온 문서는 그 창의 배율을 이어 간다
    if (peekInitialZoom(docId) === null) fitWidth()
    requestPage(startPage(docId))
    // startPage 는 ref 만 읽는다. splits 는 문서가 바뀐 때만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, pendingPageRef, requestPage])

  useEffect(() => {
    if (docId === null || previousDocId.current !== docId) return
    recordReadingPosition(docId, page)
  }, [docId, page, recordReadingPosition])

  useEffect(() => {
    onViewChange(paneId, docId === null ? null : { docId, page })
  }, [docId, onViewChange, page, paneId])
  useEffect(() => () => onViewChange(paneId, null), [onViewChange, paneId])
  // 이 창의 PDF 가 화면에 보여 주는 부분(왼쪽 바 미리보기의 사각형). 칸을 나눴으면 만지고 있는 칸 것만
  const publishViewport = useCallback((regions: readonly VisibleRegion[] | null) => {
    publishPdfViewport(paneId, regions === null || docId === null ? null : { docId, regions })
  }, [docId, paneId])

  useEffect(() => {
    const getZoom = () => splitRef.current.views[Math.min(splitRef.current.focused, splitRef.current.views.length - 1)]?.zoom ?? null
    controllersRef.current[paneId] = { docId, requestPage, getZoom }
    return () => {
      if (controllersRef.current[paneId]?.requestPage === requestPage) delete controllersRef.current[paneId]
    }
  }, [controllersRef, docId, paneId, requestPage])

  // 검색 결과로 옮기는 것은 PdfPane 이 한다(찾은 글자 자리로). 여기서 쪽 이동을 걸면 쪽 맨 위로 다시 튄다.
  // PDF 가 아직 그려지지 않은 Markdown 등은 여기 해당이 없다

  /** 쪽 칸에 친 절·표·그림 번호로 간다. 찾은 제목 줄은 칠해 둔다 */
  const goto = useCallback(async (text: string) => {
    if (meta === null) return false
    const target = parseGoto(text)
    if (target === null) {
      announceAction(t('알 수 없는 위치입니다: {text}. 예: 81, 5.1.9.3, Table 52', { text }))
      return false
    }
    const id = meta.docId
    const hit = await resolveGoto(target, {
      pageCount: meta.pageCount,
      outline: () => pdfOutline(id),
      pageText: (index) => pageTextIndex(id, index).then((pageIndex) => pageIndex.text),
    })
    if (hit === null) {
      announceAction(t('이 문서에서 찾지 못했습니다: {text}', { text }))
      return false
    }
    jumpToHitRef.current(hit)
    return true
  }, [meta])
  const jumpToHitRef = useRef<(hit: GotoHit) => void>(() => undefined)

  /** 찾은 자리로 가서(점프 기록에 남는다) 그 범위를 칠한다 */
  const jumpToHit = useCallback((hit: GotoHit) => {
    if (meta === null) return
    const id = meta.docId
    props.jumpToPage(hit.pageIndex + 1)
    if (hit.range === undefined) return
    const range = hit.range
    void pageTextIndex(id, hit.pageIndex)
      .then((index) => props.onAnchorCreated(buildAnchor(id, hit.pageIndex, index, range[0], range[1])))
      .catch(() => undefined)
  }, [meta, props])
  const hostRef = useRef<HTMLDivElement>(null)
  jumpToHitRef.current = jumpToHit

  // Ctrl+G: 마지막으로 만진 문서 패널의 쪽 칸으로
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!props.shortcutTarget) return
    const focusGoto = () => rootRef.current?.querySelector<HTMLInputElement>('input.bottombar-goto')?.focus()
    window.addEventListener('iwae:goto', focusGoto)
    return () => window.removeEventListener('iwae:goto', focusGoto)
  }, [props.shortcutTarget])
  // Ctrl+= / Ctrl+- / Ctrl+0: 마지막으로 만진 문서 칸의 확대·축소·폭 맞춤(아래 막대의 +/−/폭 맞춤과 같은 걸음)
  const zoomKeysRef = useRef<(op: string) => void>(() => undefined)
  useEffect(() => {
    if (!props.shortcutTarget) return
    const onZoom = (event: Event) => zoomKeysRef.current(String((event as CustomEvent<string>).detail))
    window.addEventListener('iwae:zoom', onZoom)
    return () => window.removeEventListener('iwae:zoom', onZoom)
  }, [props.shortcutTarget])
  // Ctrl+P: 마지막으로 만진 PDF 의 인쇄 창
  const canPrint = (tab.kind === 'pdf' && meta !== null) || tab.kind === 'markdown'
  /** Markdown 은 보이는 본문을 그대로 인쇄한다. 가리기 상자가 덮은 글은 검게 바꿔 찍는다 */
  const printMarkdownTab = () => {
    const overlays = props.overlays ?? []
    if (viewMode !== 'read') {
      // 편집 화면은 글 자리가 달라 가리기 상자를 맞출 수 없다
      if (overlays.some(isRedaction)) {
        announceAction(t('가리기 상자가 있는 문서는 「읽기」에서 인쇄하세요'))
        return
      }
      // 편집기의 모양이 아니라 지금 글(저장 전 포함)을 읽기 화면처럼 그려 찍는다
      const text = (props.vaultRoot === undefined ? null : markdownSessionText(props.vaultRoot, tab.id)) ?? props.markdownSource
      if (text === undefined) return
      void Promise.all([import('./markdownPrintHtml'), import('./pdfPrint')])
        .then(async ([render, m]) => m.printMarkdown(props.fullTitle, await render.markdownPrintHtml(text, tab.id, props.vaultRoot)))
        .catch(reportPrintFailure)
      return
    }
    const article = rootRef.current?.querySelector<HTMLElement>('.markdown-pane')
    if (article == null) return
    const html = redactedMarkdownHtml(article, overlays, markdownZoom)
    void import('./pdfPrint').then((m) => m.printMarkdown(props.fullTitle, html)).catch(reportPrintFailure)
  }
  const openPrintNow = () => (tab.kind === 'markdown' ? printMarkdownTab() : setPrintOpen(true))
  // 단축키도 늘 지금의 문서·가리기 상자로 찍는다(처음 열었을 때의 것을 붙들지 않는다)
  const openPrintRef = useRef(openPrintNow)
  openPrintRef.current = openPrintNow
  useEffect(() => {
    if (!props.shortcutTarget || !canPrint) return
    const openPrint = () => openPrintRef.current()
    window.addEventListener('iwae:print', openPrint)
    return () => window.removeEventListener('iwae:print', openPrint)
  }, [canPrint, props.shortcutTarget])

  const isPdf = tab.kind === 'pdf'
  // 이 문서의 책갈피 핀(칸마다 같은 핀이 막대 옆에 꽂힌다)
  const docPins = useMemo(() => (docId === null ? [] : props.pins.filter((pin) => pin.docId === docId)), [docId, props.pins])
  const { onAddPin } = props
  const addPin = useCallback((page: number, y: number, title: string) => (docId === null ? '' : onAddPin(docId, page, y, title)), [docId, onAddPin])
  // 도구줄은 지금 만지는 칸 것만 상단바에 그린다. 상단바 자리가 없는 곳(시험 · 단독)에서는 칸 안에 그대로 둔다
  const hasTopBarSlot = useHasTopBarSlot()
  useOverlayToolShortcuts(props.shortcutTarget && props.paneActive !== false, setToolMode)
  // 도구줄의 「그림 넣기」가 부를 함수: 주 PDF 칸이 등록한다(PdfPane)
  const imageInserterRef = useRef<((files: File[]) => void) | null>(null)
  const setImageInserter = useCallback((insert: ((files: File[]) => void) | null) => { imageInserterRef.current = insert }, [])
  const toolbar = (
    <PaneToolbar
      // 종류가 바뀌면(같은 칸에서 PDF 탭 → Markdown 탭) 도구줄을 새로 그려 그 종류의 기억(넘침 단계 · 검색 단추)을 받는다
      key={tab.kind === 'markdown' ? 'markdown' : 'pdf'}
      kind={tab.kind === 'markdown' ? 'markdown' : 'pdf'}
      mode={toolMode}
      onModeChange={setToolMode}
      // 검색은 PDF 와 같이 왼쪽 바 「검색」 보기에서 한다(도구줄에는 검색 칸이 없다)
      fullscreen={props.fullscreen}
      onToggleFullscreen={props.onToggleFullscreen}
      pageLayout={tab.kind === 'pdf' ? { spread: props.pdfViewPrefs.spread, continuous: props.pdfViewPrefs.continuous !== false } : undefined}
      onPageLayoutChange={(layout) => props.onPdfViewPrefsChange({ ...props.pdfViewPrefs, ...layout })}
      versionLabel={tab.kind === 'pdf' ? props.versionLabel : undefined}
      onOpenVersions={tab.kind === 'pdf' ? props.onOpenVersions : undefined}
      sourceCount={props.sourceCount ?? 0}
      onOpenSources={props.onOpenSources}
      github={tab.kind === 'markdown' ? props.github : undefined}
      onCopyFile={props.onCopyFile}
      onPrint={canPrint ? openPrintNow : undefined}
      onEditPages={tab.kind === 'pdf' && docId !== null && props.onEditPages !== undefined ? () => props.onEditPages?.(docId) : undefined}
      onInsertImages={tab.kind === 'pdf' && props.onOverlayAdd !== undefined ? (files) => imageInserterRef.current?.(files) : undefined}
      marginWriting={tab.kind === 'markdown' ? props.pdfViewPrefs.markdownMarginWriting === true : props.pdfViewPrefs.marginWriting === true}
      onMarginWritingChange={tab.kind === 'markdown'
        ? (props.onOverlayAdd === undefined ? undefined : (on) => props.onPdfViewPrefsChange({ ...props.pdfViewPrefs, markdownMarginWriting: on }))
        : (on) => props.onPdfViewPrefsChange({ ...props.pdfViewPrefs, marginWriting: on })}
      cleanView={props.pdfViewPrefs.clean === true}
      onCleanViewChange={(clean) => props.onPdfViewPrefsChange({ ...props.pdfViewPrefs, clean })}
      onlyOpenNotes={tab.kind === 'pdf' ? props.pdfViewPrefs.onlyOpenNotes === true : undefined}
      onOnlyOpenNotesChange={tab.kind === 'pdf' ? (on) => props.onPdfViewPrefsChange({ ...props.pdfViewPrefs, onlyOpenNotes: on }) : undefined}
      onDisplayChange={({ clean, onlyOpenNotes }) => props.onPdfViewPrefsChange({ ...props.pdfViewPrefs, clean, ...(tab.kind === 'pdf' ? { onlyOpenNotes } : {}) })}
      splitLayout={tab.kind === 'pdf' && meta !== null ? split.layout : tab.kind === 'markdown' ? markdownSplit : undefined}
      onSplitLayoutChange={tab.kind === 'markdown' ? setMarkdownSplit : setSplitLayout}
      markdownEdit={markdownEditable ? { mode: viewMode, onChange: setViewMode, editAllowed, onAllowEdit: () => setViewMode('wysiwyg') } : undefined}
    />
  )
  // Markdown 뷰어의 배율·절(아래 막대). 배율은 Markdown 모두에 하나로 기억한다
  const [markdownZoom, setMarkdownZoomState] = useState(() => {
    try { const saved = Number(window.localStorage.getItem('iwae:md-zoom:v1')); return saved >= 50 && saved <= 300 ? saved : 100 } catch { return 100 }
  })
  // 폭 맞춤(PDF 처럼 처음엔 폭 맞춤). 배율을 직접 바꾸면 풀린다
  const [markdownFit, setMarkdownFitState] = useState(() => {
    try { return window.localStorage.getItem('iwae:md-fit:v1') !== 'off' } catch { return true }
  })
  const setMarkdownFit = useCallback((on: boolean) => {
    setMarkdownFitState(on)
    try { window.localStorage.setItem('iwae:md-fit:v1', on ? 'on' : 'off') } catch { /* 이번 실행에만 */ }
  }, [])
  const setMarkdownZoom = useCallback((value: number) => {
    const next = Math.min(Math.max(Math.round(value), 50), 300)
    setMarkdownZoomState(next)
    setMarkdownFit(false)
    try { window.localStorage.setItem('iwae:md-zoom:v1', String(next)) } catch { /* 이번 실행에만 */ }
  }, [setMarkdownFit])
  // 폭 맞춤이 잰 배율(저장하지 않는다 — 다음에도 창 폭에 맞춰 다시 잰다)
  const onMarkdownFitZoom = useCallback((value: number) => setMarkdownZoomState(value), [])
  const [markdownSections, setMarkdownSections] = useState({ current: 0, count: 1 })
  const onMarkdownSectionsChange = useCallback((current: number, count: number) => setMarkdownSections((value) => (value.current === current && value.count === count ? value : { current, count })), [])
  const [markdownSectionRequest, setMarkdownSectionRequest] = useState<{ index: number; nonce: number } | null>(null)
  // PDF 창에는 Markdown 발췌 출처를 뺀 것만 — 매번 새 배열이면 PdfPane 이 쓸데없이 다시 그린다
  const pdfSourceHighlights = useMemo(
    () => props.sourceHighlights.filter((source): source is VisiblePdfSourceReference => source.relation !== 'markdown-excerpt'),
    [props.sourceHighlights],
  )
  // Markdown 검색(왼쪽 바 「검색」 보기)
  const [markdownHits, setMarkdownHits] = useState<readonly MarkdownSearchHit[]>([])
  const [markdownHitIndex, setMarkdownHitIndex] = useState(-1)
  const [markdownSearchJump, setMarkdownSearchJump] = useState<{ index: number; nonce: number } | null>(null)
  // 다른 문서로 바뀌면 앞 문서의 「이 자리로」는 버린다
  const [markdownSearchTab, setMarkdownSearchTab] = useState(tab.id)
  if (markdownSearchTab !== tab.id) {
    setMarkdownSearchTab(tab.id)
    setMarkdownSearchJump(null)
  }
  /** queryChanged: 검색어를 바꿔서 온 결과만 그 자리로 간다(문서를 바꾸거나 형광펜만 바뀌면 보던 자리를 둔다) */
  const onMarkdownSearchHits = useCallback((hits: readonly MarkdownSearchHit[], startIndex: number, queryChanged: boolean) => {
    setMarkdownHits(hits)
    if (!queryChanged) {
      setMarkdownHitIndex((current) => (current >= 0 && current < hits.length ? current : startIndex))
      return
    }
    setMarkdownHitIndex(startIndex)
    if (startIndex >= 0) setMarkdownSearchJump({ index: startIndex, nonce: Date.now() })
  }, [])
  const selectMarkdownHit = (index: number) => {
    setMarkdownHitIndex(index)
    setMarkdownSearchJump({ index, nonce: Date.now() })
  }
  // 왼쪽 바 「목차」(App)와 절을 주고받는다: 지금 절은 저장소로(App 을 다시 그리지 않는다), 가자는 요청은 이벤트로
  useEffect(() => {
    if (tab.kind !== 'markdown') return
    publishMarkdownSection(tab.id, markdownSections.current)
  }, [markdownSections, tab.id, tab.kind])
  useEffect(() => {
    if (tab.kind !== 'markdown') return
    const go = (event: Event) => {
      const detail = (event as CustomEvent<{ path: string; index: number }>).detail
      if (detail?.path === tab.id) setMarkdownSectionRequest({ index: detail.index, nonce: Date.now() })
    }
    window.addEventListener('iwae:md-section-go', go)
    return () => window.removeEventListener('iwae:md-section-go', go)
  }, [tab.id, tab.kind])
  zoomKeysRef.current = (op) => {
    if (tab.kind === 'markdown') {
      if (op === 'in') setMarkdownZoom(stepZoom(markdownZoom, 1))
      else if (op === 'out') setMarkdownZoom(stepZoom(markdownZoom, -1))
      // 편집 화면에는 폭 맞춤이 없다: 아래 막대의 맞춤 단추처럼 100%
      else if (viewMode !== 'read') setMarkdownZoom(100)
      else setMarkdownFit(true)
    } else if (tab.kind === 'pdf') {
      if (op === 'in') setZoom((value) => stepZoom(value, 1))
      else if (op === 'out') setZoom((value) => stepZoom(value, -1))
      else fitWidth()
    }
  }
  const markdownBottomBar = tab.kind === 'markdown' ? (
    <PdfBottomBar
      zoomPercent={Math.round(markdownZoom)}
      page={markdownSections.current + 1}
      pageCount={markdownSections.count}
      onZoomIn={() => setMarkdownZoom(stepZoom(markdownZoom, 1))}
      onZoomOut={() => setMarkdownZoom(stepZoom(markdownZoom, -1))}
      onFitWidth={() => setMarkdownFit(true)}
      onFitPage={() => setMarkdownFit(true)}
      fitWidthActive={markdownFit}
      onActualSize={() => setMarkdownZoom(100)}
      onZoomChange={setMarkdownZoom}
      onPageChange={(value) => setMarkdownSectionRequest({ index: Math.max(value - 1, 0), nonce: Date.now() })}
      canGoBack={props.canGoBack}
      canGoForward={props.canGoForward}
      onBack={props.onBack}
      onForward={props.onForward}
    />
  ) : undefined
  // 편집 화면(편집 · 원문 · 나란히)의 아래 막대: 절 이동은 읽기 화면과 같고, 폭 맞춤은 읽기 화면의 일이라 100% 로 돌린다
  const markdownEditBottomBar = tab.kind === 'markdown' ? (
    <PdfBottomBar
      zoomPercent={Math.round(markdownZoom)}
      page={markdownSections.current + 1}
      pageCount={markdownSections.count}
      onZoomIn={() => setMarkdownZoom(stepZoom(markdownZoom, 1))}
      onZoomOut={() => setMarkdownZoom(stepZoom(markdownZoom, -1))}
      onFitWidth={() => setMarkdownZoom(100)}
      onFitPage={() => setMarkdownZoom(100)}
      onActualSize={() => setMarkdownZoom(100)}
      onZoomChange={setMarkdownZoom}
      onPageChange={(value) => setMarkdownSectionRequest({ index: Math.max(value - 1, 0), nonce: Date.now() })}
      canGoBack={props.canGoBack}
      canGoForward={props.canGoForward}
      onBack={props.onBack}
      onForward={props.onForward}
    />
  ) : undefined
  const bottomBar = isPdf ? (
    <PdfBottomBar
      zoomPercent={zoom}
      page={meta === null ? 0 : page}
      pageCount={meta?.pageCount ?? 0}
      onZoomIn={() => setZoom((value) => stepZoom(value, 1))}
      onZoomOut={() => setZoom((value) => stepZoom(value, -1))}
      onFitWidth={fitWidth}
      onFitPage={() => setFocusedZoom((current) => ({ ...current, fit: 'page' }))}
      onFitHeight={() => setFocusedZoom((current) => ({ ...current, fit: 'height' }))}
      onActualSize={() => setFocusedZoom({ fit: null, actual: 100 })}
      onZoomChange={setZoom}
      onPageChange={requestPage}
      pageStep={spreadColumns(props.pdfViewPrefs.spread)}
      canGoBack={props.canGoBack}
      canGoForward={props.canGoForward}
      onBack={props.onBack}
      onForward={props.onForward}
      onGoto={goto}
      extraControls={(
        <PdfViewMenu
          prefs={props.pdfViewPrefs}
          rotation={meta === null ? 0 : props.rotations[meta.docId] ?? 0}
          onPrefsChange={props.onPdfViewPrefsChange}
          onRotate={() => {
            if (meta === null) return
            const id = meta.docId
            props.onRotationsChange((current) => ({ ...current, [id]: nextRotation(current[id] ?? 0) }))
          }}
        />
      )}
    />
  ) : undefined

  return (
    <div className="pane-doc" ref={rootRef}>
      {printOpen && meta !== null ? (
        <Suspense fallback={null}>
        <PdfPrintDialog
          pageCount={meta.pageCount}
          page={page}
          docId={meta.docId}
          pageSizes={meta.pageSizes}
          onClose={() => setPrintOpen(false)}
          onPrint={(pages, options) => {
            setPrintOpen(false)
            void import('./pdfPrint').then((m) => m.printPdfPages(meta.docId, pages, props.fullTitle, options, meta.pageSizes[pages[0] ?? 0], { pageSizes: meta.pageSizes, overlays: props.overlays ?? [], ...(props.vaultRoot === undefined ? {} : { loadImage: (src: string) => loadPdfImageUrl({ root: props.vaultRoot! }, src) }) })).catch(reportPrintFailure)
          }}
        />
        </Suspense>
      ) : null}
      {hasTopBarSlot ? <TopBarToolbar>{toolbar}</TopBarToolbar> : null}
      <PaneShell
        state={props.state}
        emptyHint=""
        placeholder={props.placeholder}
        toolbar={hasTopBarSlot ? undefined : toolbar}
        bottomBar={bottomBar ?? (viewMode === 'read' ? markdownBottomBar : markdownEditBottomBar)}
        renderBody={() => {
          const renderMarkdownCell = (index: number) => props.markdownSource === undefined ? null : (
              <MarkdownPane
                key={index}
                primary={index === 0}
                path={tab.id}
                format={documentFormatOf(tab.id) ?? 'markdown'}
                sourceFileId={props.markdownSourceFileId}
                vaultRoot={props.vaultRoot}
                onOpenDocument={props.onOpenMarkdownPath}
                onExternalLink={props.onExternalLink}
                title={tab.title}
                source={props.markdownSource}
                theme={props.markdownTheme}
                interactionMode={toolMode}
                onInteractionModeChange={setToolMode}
                boxHighlights={props.persistentHighlights}
                onBoxHighlightCreated={props.onPersistentHighlightCreated}
                onBoxHighlightUpdated={props.onPersistentHighlightUpdated}
                onBoxHighlightRemoved={props.onPersistentHighlightRemoved}
                overlays={props.overlays}
                onOverlayAdd={props.onOverlayAdd === undefined ? undefined : (overlay) => props.onOverlayAdd?.(tab.id, overlay)}
                onOverlayUpdate={props.onOverlayUpdate === undefined ? undefined : (id, patch) => props.onOverlayUpdate?.(tab.id, id, patch)}
                onOverlayRemove={props.onOverlayRemove === undefined ? undefined : (id) => props.onOverlayRemove?.(tab.id, id)}
                onSearchHits={onMarkdownSearchHits}
                searchJump={markdownSearchJump}
                pins={props.pins.filter((pin) => pin.docId === tab.id)}
                onAddPin={(page, y, pinTitle) => props.onAddPin(tab.id, page, y, pinTitle)}
                onUpdatePin={props.onUpdatePin}
                onMovePin={props.onMovePin}
                onRemovePin={props.onRemovePin}
                searchQuery={markdownQuery}
                onTranslateSelection={props.onTranslateMarkdownSelection}
                onSearchDocuments={props.onSearchDocumentsText}
                clean={props.pdfViewPrefs.clean === true}
                onSendTranslatedSelection={props.onSendTranslatedMarkdownSelection}
                persistentHighlights={props.markdownHighlights}
                onPersistentHighlightCreated={props.onMarkdownHighlightCreated}
                onPersistentHighlightRemoved={props.onMarkdownHighlightRemoved}
                sourceHighlights={props.sourceHighlights}
                jumpRequest={props.markdownJumpRequest?.path === tab.id ? props.markdownJumpRequest : null}
                onJumpHandled={props.onMarkdownJumpHandled}
                zoom={markdownZoom}
                onZoomChange={setMarkdownZoom}
                fitWidth={markdownFit && index === 0}
                marginWriting={props.pdfViewPrefs.markdownMarginWriting === true}
                onFitZoom={onMarkdownFitZoom}
                onSectionsChange={onMarkdownSectionsChange}
                sectionRequest={markdownSectionRequest}
              />
          )
          if (tab.kind === 'markdown') {
            const source = props.markdownSource
            if (source !== undefined && viewMode !== 'read' && props.vaultRoot !== undefined) {
              return (
                <Suspense fallback={null}>
                <MarkdownEditPane
                  key={tab.id}
                  path={tab.id}
                  vaultRoot={props.vaultRoot}
                  title={tab.title}
                  theme={props.markdownTheme}
                  zoom={markdownZoom}
                  onZoomChange={setMarkdownZoom}
                  onSectionsChange={onMarkdownSectionsChange}
                  sectionRequest={markdownSectionRequest}
                  mode={viewMode}
                  onModeChange={setViewMode}
                  externalText={source}
                  onSaved={(path, text) => props.onMarkdownSaved?.(path, text)}
                  autoFocus={freshPath === tab.id}
                  searchSlot={props.shortcutTarget ? props.searchSlot ?? null : null}
                  searchQuery={markdownQuery}
                  onSearchQueryChange={setMarkdownQuery}
                />
                </Suspense>
              )
            }
            return source === undefined ? null : (
              <>
              {props.searchSlot != null && props.shortcutTarget ? createPortal(
                <MarkdownSearchPanel
                  query={markdownQuery}
                  onQueryChange={setMarkdownQuery}
                  hits={markdownHits}
                  activeIndex={markdownHitIndex}
                  onSelect={selectMarkdownHit}
                />,
                props.searchSlot,
              ) : null}
              {(() => {
                const layout = pdfSplitLayout(markdownSplit)
                if (layout.cells.length === 1) return renderMarkdownCell(0)
                return (
                  <div ref={markdownSplitRef} className="pdf-split pdf-split-multi markdown-split" style={{ gridTemplateColumns: markdownFractions.cols.map((value) => `minmax(0, ${value}fr)`).join(' '), gridTemplateRows: markdownFractions.rows.map((value) => `minmax(0, ${value}fr)`).join(' ') }}>
                    {layout.cells.map((place, index) => (
                      <div key={index} className="pdf-split-cell markdown-split-cell" style={{ gridColumn: `${place.col + 1} / span ${place.colSpan}`, gridRow: `${place.row + 1} / span ${place.rowSpan}` }}>
                        <button type="button" className="pdf-split-cell-close" aria-label={t('{n}번 칸 닫기', { n: index + 1 })} title={t('칸 닫기')} onClick={() => setMarkdownSplit(closeSplitCell(markdownSplit, index).layout)}>
                          <X size={12} weight="bold" aria-hidden="true" />
                        </button>
                        {renderMarkdownCell(index)}
                      </div>
                    ))}
                    {splitDividers(layout).map((divider) => (
                      <div
                        key={`${divider.axis}-${divider.boundary}-${divider.start}`}
                        className={`pdf-split-divider pdf-split-divider-${divider.axis}`}
                        role="separator"
                        aria-orientation={divider.axis === 'col' ? 'vertical' : 'horizontal'}
                        aria-label={t('칸 크기 조절')}
                        style={dividerStyle(divider, markdownFractions.cols, markdownFractions.rows)}
                        onPointerDown={dragMarkdownDivider(divider.axis, divider.boundary)}
                      />
                    ))}
                  </div>
                )
              })()}
              </>
            )
          }
          // iwae:// 는 이미 열린 문서만 그린다. 메타가 없으면 자리표시자로 물러난다.
          if (meta === null) return null
          return (
            // 마우스 옆 단추(뒤로·앞으로)는 App 이 창 전체에서 받는다
            <div className={`pdf-pane-host${props.pdfViewPrefs.clean === true ? ' pdf-clean-view' : ''}`} ref={hostRef}>
              <CrossRefPreview
                hostRef={hostRef}
                docId={meta.docId}
                pageCount={meta.pageCount}
                pageSizes={meta.pageSizes}
                enabled={toolMode === 'text'}
                onJump={jumpToHit}
              />
              {/* PDF 검색은 왼쪽 바(「PDF 검색」 보기)에 붙인다. 마지막으로 만진 문서 패널만 */}
              {props.searchSlot != null && props.shortcutTarget ? createPortal(
                <PdfSearchPanel
                  docked
                  outline={searchOutline}
                  query={pdfQuery}
                  onQueryChange={setPdfQuery}
                  search={panelSearch}
                  options={searchOptions}
                  onOptionsChange={(options) => { armSearchJump(); setSearchOptions(options) }}
                  // 쪽 이동이 아니라 찾은 글자 자리로(PdfPane). 같은 결과를 다시 눌러도 다시 간다
                  onSelectMatch={jumpToSearchResult}
                  shortcutTarget={props.shortcutTarget}
                  pageSizes={meta.pageSizes}
                />,
                props.searchSlot,
              ) : null}
              {/* 화면 나누기: 같은 PDF 를 칸마다 다른 쪽으로 본다. 누른 칸이 위·아래 막대가 다루는 칸이 된다 */}
              <div
                ref={splitRootRef}
                className={`pdf-split${split.views.length > 1 ? ' pdf-split-multi' : ''}`}
                data-split-layout={split.layout}
                style={{
                  gridTemplateColumns: split.cols.map((value) => `minmax(0, ${value}fr)`).join(' '),
                  gridTemplateRows: split.rows.map((value) => `minmax(0, ${value}fr)`).join(' '),
                }}
              >
                {splitLayout.cells.map((place, index) => {
                  const cell = split.views[index]
                  const handlers = cellHandlers[index]
                  if (cell === undefined || handlers === undefined) return null
                  const cellZoom = zoomFor(cell)
                  return (
                    <div
                      key={index}
                      className={`pdf-split-cell${split.views.length > 1 && index === focused ? ' pdf-split-cell-focused' : ''}`}
                      data-split-cell={index}
                      style={{ gridColumn: `${place.col + 1} / span ${place.colSpan}`, gridRow: `${place.row + 1} / span ${place.rowSpan}` }}
                      onPointerDownCapture={handlers.onFocus}
                    >
                  {split.views.length > 1 ? (
                    <button
                      type="button"
                      className="pdf-split-cell-close"
                      aria-label={t('{n}번 칸 닫기', { n: index + 1 })}
                      title={t('칸 닫기')}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => closeSplitCellAt(index)}
                    >
                      <X size={12} weight="bold" aria-hidden="true" />
                    </button>
                  ) : null}
                  <PdfPane
                    // 쪽 편집으로 내용이 바뀌면(해시가 바뀜) 새로 그린다 — 글자 위치 캐시가 예전 쪽 것이다
                    key={`${meta.docId}:${meta.sha256}:${index}`}
                    primary={index === focused}
                    clean={props.pdfViewPrefs.clean === true}
                    onlyOpenNotes={props.pdfViewPrefs.onlyOpenNotes === true}
                    docId={meta.docId}
                    title={meta.title}
                    pageSizes={meta.pageSizes}
                    hasText={meta.hasText}
                    blank={meta.blank === true}
                    zoomPercent={cellZoom.paneZoom}
                    zoomScale={cellZoom.zoomScale}
                    onPageChange={handlers.onPageChange}
                    onVisibleRegions={index === focused ? publishViewport : undefined}
                    pageRequest={cell.request}
                    viewKey={`${tab.id}:${index}`}
                    searchJumpNonce={searchJumpNonce}
                    searchAutoJump={searchJump.armed}
                    onViewportChange={handlers.onViewportChange}
                    onZoomChange={handlers.onZoomChange}
                    highlightAnchor={props.draftHighlight?.docId === meta.docId ? props.draftHighlight : null}
                    aiPointer={props.aiPointer?.docId === meta.docId ? props.aiPointer : null}
                    onAiPointerDismiss={props.onAiPointerDismiss}
                    sourceHighlights={pdfSourceHighlights}
                    searchMatches={search.matches}
                    activeSearchMatchId={activeSearchMatch?.id ?? null}
                    interactionMode={toolMode}
                    onInteractionModeChange={setToolMode}
                    persistentHighlights={props.persistentHighlights}
                    onPersistentHighlightCreated={props.onPersistentHighlightCreated}
                    onPersistentHighlightRemoved={props.onPersistentHighlightRemoved}
                    onPersistentHighlightUpdated={props.onPersistentHighlightUpdated}
                    onPersistentHighlightsPatched={props.onPersistentHighlightsPatched}
                    spread={props.pdfViewPrefs.spread}
                    marginWriting={props.pdfViewPrefs.marginWriting === true}
                    continuous={props.pdfViewPrefs.continuous !== false}
                    tone={props.pdfViewPrefs.tone ?? 'none'}
                    onSendToCanvas={props.onSendToCanvas}
                    onCopyWithSource={props.onCopyWithSource}
                    onSearchDocuments={props.onSearchDocuments}
                    onTranslateSelection={props.onTranslateSelection}
                    onSendTranslatedSelection={props.onSendTranslatedSelection}
                    onAnchorCreated={props.onAnchorCreated}
                    onLinkNavigate={props.jumpToPage}
                    flashHighlightId={props.flashHighlightId}
                    invert={props.pdfViewPrefs.invert}
                    pins={docPins}
                    overlays={props.overlays}
                    vaultRoot={props.vaultRoot}
                    imagePasteActive={props.shortcutTarget && props.paneActive !== false}
                    onImageInserterChange={index === focused ? setImageInserter : undefined}
                    onOverlayAdd={props.onOverlayAdd === undefined ? undefined : (overlay) => props.onOverlayAdd?.(meta.docId, overlay)}
                    onOverlayUpdate={props.onOverlayUpdate === undefined ? undefined : (id, patch) => props.onOverlayUpdate?.(meta.docId, id, patch)}
                    onOverlayRemove={props.onOverlayRemove === undefined ? undefined : (id) => props.onOverlayRemove?.(meta.docId, id)}
                    onAddPin={addPin}
                    onUpdatePin={props.onUpdatePin}
                    onMovePin={props.onMovePin}
                    onRemovePin={props.onRemovePin}
                    onAddPage={props.onAddPdfPage !== undefined && props.canAddPdfPage?.(meta.docId) === true ? () => props.onAddPdfPage!(meta.docId) : undefined}
                    rotation={props.rotations[meta.docId] ?? 0}
                    onExternalLink={props.onExternalLink}
                  />
                    </div>
                  )
                })}
                {splitDividers(splitLayout).map((divider) => (
                  <div
                    key={`${divider.axis}:${divider.boundary}:${divider.start}`}
                    className={`pdf-split-divider pdf-split-divider-${divider.axis}`}
                    role="separator"
                    aria-orientation={divider.axis === 'col' ? 'vertical' : 'horizontal'}
                    aria-label={t('칸 크기 조절')}
                    style={dividerStyle(divider, split.cols, split.rows)}
                    onPointerDown={dragDivider(divider.axis, divider.boundary)}
                  />
                ))}
              </div>
            </div>
          )
        }}
      />
    </div>
  )
}
