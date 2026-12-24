import { createPinPressTracker } from './pinGesture'
import { notifyMemoArrival } from '../app/workspace/memoLink'
import { Plus } from '@phosphor-icons/react'
import { BoxMemoIcon } from '../ui/icons/toolIcons'
import { otherNoteTipBody } from './otherNoteTip'
import { useHighlightTool } from './highlightToolStore'
import { patchToolStyle, useFormatSampling, useOverlayTool, useToolStyle } from './overlayToolStore'
import { applySamplePick } from './formatSamplerPdf'
import { setFormatSampling } from './overlayToolStore'
import { HighlighterStrip } from './HighlighterTool'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent, type UIEvent, type WheelEvent as ReactWheelEvent } from 'react'
import { PdfPins, PinHead, type PlacedPin, type PdfPinPatchInput } from './PdfPins'
import type { PdfBookmark } from '../core/pdfBookmarks'
import { vaultFileTarget } from '../core/vaultFileLink'
import type { Anchor } from '../core/anchor'
import type { PageTextIndex } from '../core/textIndex'

const EMPTY_PAGE_TEXT_INDEX: PageTextIndex = { text: '', chars: [] }
import type { VisiblePdfSourceReference } from '../core/workspaceSources'
import type { PdfSearchMatch } from '../core/pdfSearch'
import type { PdfExcerptSelection } from '../core/pdfExcerpt'
import { prewarmPdfTextDetector } from './ocrTextDetector'
import { ScanBadge } from './ScanBadge'
import { getAppPrefs } from '../app/appPrefs'
import { PAGE_GAP, dominantPage, layoutPages, layoutSpread, pageUnitAt, spreadHeight, totalHeight, visibleRange, visibleRegions, type SpreadBox, type VisibleRegion } from './pageLayout'
import { rotateRect } from '../core/pdfPageEdit'
import { spreadColumns, type PdfRotation, type PdfSpread } from '../core/pdfViewPrefs'
import { renderWidthFor } from './renderWidth'
import { marginFractionOf, pageWidthInRow } from '../core/marginWriting'
import { PageImage, prefetchPreviews } from './PageImage'
import { stepZoom } from '../core/pdfZoom'
import { pageTextIndex, pdfOutline, pdfPageLinks, type PdfLink, type PdfOutlineEntry } from '../bridge/pdf'
import { useOtherNoteHighlights } from '../app/documents/highlightColorStyle'
import { SelectionLayer, type PdfHighlightColor, type PdfInteractionMode } from './SelectionLayer'
import { LinkLayer } from './LinkLayer'
import { HighlightPopover } from './HighlightPopover'
import { MemoFormatSlotContext, type MemoContent } from './MemoEditor'
import { PdfBoxMemos } from './PdfBoxMemos'
import { PdfOverlayLayer } from './PdfOverlayLayer'
import { PdfFloatPalette, PdfOverlayPalette } from './PdfOverlayPalette'
import type { OverlayPatch, PdfOverlay } from '../core/pdfOverlays'
import { loadPdfImageUrl, PdfImageError, readImageSize, storePdfImage } from '../bridge/pdfImages'
import { MAX_PDF_IMAGE_BYTES } from '../core/pdfImages'
import { buildImageBoxes, imageFilesOf, imageProblemMessage, pageHitAtPoint, PDF_IMAGE_DROP_EVENT, useImagePaste, type ImagePlacement, type PdfImageDropDetail, type StoredImage } from './pdfImageInput'
import { announceAction } from '../app/actionFeedback'
import { BOX_DEFAULT_WIDTH, placeBoxMemo } from '../core/boxMemo'
import { useMemoNoteApi } from './memoNoteContext'
import { flushPaneLinks, registerPaneLinks, type LinkItem, type PaneLinkSnapshot } from '../app/workspace/workspaceLinks'
import { sourceTargetItems } from '../app/workspace/sourceLinkItems'
import { getAttachRequest, setAttachRequest, useMemoHoverReporter, usePaneChannel, usePointSignalReceiver, usePublishRoutedMemoDraft, useRevealMemo, useWorkspaceLink, announceNoOpenNote, noteVisibleFor, type AttachRequest } from '../app/workspace/workspaceContext'
import { addMemoRef, insertBlock, memoBlock, memoHighlightIds, memoNoteTitleOf, type MemoNote, type MemoTicket } from '../core/memoNote'
import { createTextExcerptSelection } from '../core/pdfExcerpt'
import { createPersistentPdfHighlightAmong, highlightSpotId, withUniqueHighlightId, updatePersistentPdfHighlight, type PersistentPdfHighlight, type PersistentPdfHighlightPatch } from './persistentHighlight'
import { markFreshHighlight, isFreshHighlight } from './freshHighlight'
import { filterToOpenNotes } from './openNoteFilter'
import type { PdfSelectionTranslation } from './SelectionActions'
import { createFrameScheduler } from '../core/frameScheduler'
import '../ui/pdf-followup.css'
import { AiPointerLayer, useAiPointerDismiss, type AiPointer } from './AiPointerLayer'
import { t } from '../i18n'
import { shortcutText } from '../core/shortcutRegistry'

/**
 * 페이지 사이의 간격(px).
 *
 * **layoutPages 와 totalHeight 에 같은 값을 줘야 한다.** totalHeight 는
 * layoutPages 의 결과를 믿지 않고 gap 을 스스로 다시 더한다 — 두 곳에 다른
 * 값이 들어가면 스크롤 막대의 길이와 페이지의 실제 위치가 조금씩 어긋나고,
 * 1,000쪽 문서의 끝에서는 그 오차가 페이지 수만큼 쌓여 마지막 장에 닿지
 * 못한다. 그래서 상수를 하나만 두고 둘 다 여기서 받아 간다.
 */
/** 쪽 사이 · 위아래 틈(칸 사이 틈 --pane-gap 과 같은 6px) */
const PAGE_GUTTER = 6
/** 마지막 쪽 아래 「쪽 추가」 단추 자리의 높이와, 쪽과의 간격·단추 높이 */
const ADD_PAGE_BAR = 62
const ADD_PAGE_GAP = 12
const ADD_PAGE_HEIGHT = 36
/** 폭 맞춤일 때 쪽 좌우 틈: 0 — 쪽이 본문 폭을 꽉 채운다(스크롤 막대는 위에 떠 있다) */
const PAGE_SIDE_GUTTER = 0

/**
 * 보이는 범위 앞뒤로 더 그릴 페이지 수.
 *
 * 0 이면 스크롤한 그 순간에야 다음 장을 요청하게 되어, 렌더가 끝날 때까지
 * 빈 칸을 보게 된다(Rust 쪽 렌더가 13–29ms 에 큐 대기가 더 붙는다).
 * 1 이면 다음 장이 이미 와 있다. 크게 잡을수록 헛되이 큐를 채우므로
 * — 그 큐에는 취소가 없다 — 한 장이면 충분하다.
 */
/** 스크롤 막대 목차는 1 → 1.1 → 1.1.1 까지 */
const SCROLLBAR_OUTLINE_DEPTH = 2
/** 막대 옆 제목 사이의 최소 간격(px). 이보다 가까우면 작은 단계 제목은 눈금만 남긴다 */
const SCROLLBAR_LABEL_GAP = 19

const OVERSCAN = 2
/** 패널 구분선을 끄는 동안 PDF 폭 맞춤 간격(ms) */
const RESIZE_THROTTLE_MS = 120
/** 보이는 쪽 범위가 이만큼(쪽) 넘게 한 번에 건너뛰면 스크롤바를 끌어 가는 중으로 보고, 멈출 때까지 글자·링크 읽기를 미룬다 */
const FAST_SCROLL_JUMP_PAGES = 3
const FAST_SCROLL_SETTLE_MS = 150

/**
 * 글자·링크를 읽을 쪽 범위. 천천히 넘길 때는 바로 따라가지만, 스크롤바를 끌어 수백 쪽을 지나갈 때는
 * 지나치는 쪽마다 요청을 보내지 않고 멈춘 자리의 쪽만 읽는다(쪽마다 수백 KB 의 JSON 을 풀다가 화면이 끊기던 것).
 */
function useSettledPageRange(start: number, end: number): { readonly start: number; readonly end: number } {
  const [range, setRange] = useState({ start, end })
  useEffect(() => {
    if (range.start === start && range.end === end) return
    const near = Math.abs(start - range.start) <= FAST_SCROLL_JUMP_PAGES && Math.abs(end - range.end) <= FAST_SCROLL_JUMP_PAGES
    if (near) {
      setRange({ start, end })
      return
    }
    const timer = window.setTimeout(() => setRange({ start, end }), FAST_SCROLL_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [start, end, range.start, range.end])
  return range
}
/** 화면 앞뒤로 미리보기를 미리 받아 둘 쪽 수 */
const PREVIEW_PREFETCH = 4
/** 스크롤이 이만큼(ms) 멎은 뒤에야 미리보기를 미리 받는다 */
const PREVIEW_PREFETCH_IDLE_MS = 150

/**
 * 보기마다 마지막 스크롤 자리. 탭을 바꾸면 PdfPane 이 내려갔다 다시 올라오므로 컴포넌트 밖에 둔다.
 * 쪽 번호 + 그 쪽 안의 비율로 적어, 그 사이 창 폭·배율이 바뀌어도 같은 글 자리로 돌아온다.
 */
interface SavedPdfScroll {
  readonly page: number
  readonly fractionY: number
  readonly scrollLeft: number
  /** 적을 때 따르던 쪽 이동 요청. 돌아왔을 때 요청이 바뀌었으면 적어 둔 자리 대신 요청을 따른다 */
  readonly request: { readonly page: number; readonly nonce: number } | null
}
const savedPdfScrolls = new Map<string, SavedPdfScroll>()
const SAVED_PDF_SCROLL_LIMIT = 200

interface PdfPaneProps {
  /** pdf_open 이 돌려준 12자리 16진수 */
  docId: string
  /** 페이지별 (폭, 높이). 0-기반이고 길이가 곧 페이지 수다. */
  pageSizes: readonly (readonly [number, number])[]
  /** false 면 스캔본 */
  hasText: boolean
  /** 아무것도 없는 빈 쪽뿐인 문서(빈 PDF). 글자가 없어도 스캔본 표시·OCR 준비를 하지 않는다 */
  blank?: boolean
  title?: string
  zoomPercent?: number
  /** zoomPercent(폭 맞춤 = 100) 1 이 화면에 보이는 실제 크기 배율로 얼마인가. Ctrl+휠이 실제 배율 단계를 밟게 한다 */
  zoomScale?: number
  onPageChange?: (page: number) => void
  /** 지금 화면에 보이는 쪽 부분들(스크롤·확대마다). 왼쪽 바 미리보기가 보고 있는 곳을 그린다. 돌린 보기에서는 null */
  onVisibleRegions?: (regions: readonly VisibleRegion[] | null) => void
  pageRequest?: { page: number; nonce: number }
  /**
   * 이 보기의 열쇠(탭 id + 칸 번호). 주면 다른 탭을 보고 돌아왔을 때 쪽 안의 스크롤 자리까지 되살린다.
   * 그 사이 새 쪽 이동 요청(pageRequest 가 바뀜)이 왔으면 요청을 따른다.
   */
  viewKey?: string
  /** 검색 결과를 눌렀다(같은 결과를 다시 눌러도 그 자리로 다시 간다) */
  searchJumpNonce?: number
  /** false 면 지금 결과로 옮기지 않는다(탭으로 돌아와 다시 찾은 것처럼 사람이 시키지 않은 때) */
  searchAutoJump?: boolean
  onViewportChange?: (viewport: Measured) => void
  onZoomChange?: (zoomPercent: number) => void
  /** 글자를 골랐다. null 이면 고른 것을 지웠다(메모로 바꾼 뒤 등) */
  onAnchorCreated?: (anchor: Anchor | null) => void
  onPersistentHighlightCreated?: (highlight: PersistentPdfHighlight) => void
  onPersistentHighlightRemoved?: (highlightId: string) => void
  persistentHighlights?: readonly PersistentPdfHighlight[]
  highlightAnchor?: Anchor | null
  /** AI 가 가리킨 자리(저장되지 않는 임시 표시). 선택(highlightAnchor)과 따로 그린다 */
  aiPointer?: AiPointer | null
  /** Esc·쪽 클릭으로 AI 가리킴을 지운다 */
  onAiPointerDismiss?: () => void
  sourceHighlights?: readonly VisiblePdfSourceReference[]
  searchMatches?: readonly PdfSearchMatch[]
  activeSearchMatchId?: string | null
  interactionMode?: PdfInteractionMode
  highlightColor?: PdfHighlightColor
  onInteractionModeChange?: (mode: PdfInteractionMode) => void
  onHighlightColorChange?: (color: PdfHighlightColor) => void
  onSendToCanvas?: (selection: PdfExcerptSelection) => void
  onCopyWithSource?: (selection: PdfExcerptSelection) => void
  onSearchDocuments?: (selection: PdfExcerptSelection) => void
  onTranslateSelection?: (selection: PdfExcerptSelection) => Promise<PdfSelectionTranslation | null>
  onSendTranslatedSelection?: (
    selection: PdfExcerptSelection,
    translation: PdfSelectionTranslation,
  ) => void
  /** 문서 안 링크를 눌렀다. 1-기반 쪽 번호 */
  onLinkNavigate?: (page: number) => void
  /** 외부 링크를 눌렀다. 여는 것은 확인을 받은 뒤 App 이 한다 */
  onExternalLink?: (uri: string) => void
  /** 한 쪽씩 / 두 쪽 펼침 */
  spread?: PdfSpread
  /** false 면 넘겨 보기: 한 화면에 한 쪽(두 장 보기면 한 쌍)만 두고 휠이 끝에 닿으면 다음 쪽으로 넘긴다 */
  continuous?: boolean
  /** 페이지 배경 색조. 야간은 invert 가 맡는다 */
  tone?: 'none' | 'sepia' | 'green'
  /** 화면에서만 돌린다. 돌아간 동안 선택·형광펜·링크는 쉰다 */
  rotation?: PdfRotation
  /** 페이지 그림의 색을 뒤집는다(어두운 테마용) */
  invert?: boolean
  /** 잠깐 깜빡일 형광펜. 주석 패널에서 고른 항목이다 */
  flashHighlightId?: string | null
  /** 형광펜 메모 창에서 색·메모를 고쳤다 */
  onPersistentHighlightUpdated?: (id: string, patch: PersistentPdfHighlightPatch) => void
  /** 여러 메모를 한 번에 고친다(순서 바꾸기·모두 접기). 저장은 한 번 */
  onPersistentHighlightsPatched?: (patches: ReadonlyArray<{ readonly id: string; readonly patch: PersistentPdfHighlightPatch }>) => void
  /**
   * 화면 나누기에서 지금 고른 칸인가. 형광펜 도구는 이 칸 하나만 그린다(기본 true).
   * 나머지 칸은 같은 PDF 의 다른 쪽을 보여 주기만 한다
   */
  primary?: boolean
  /** 여백 필기: 쪽 좌우(여러 장 보기는 줄의 바깥 양쪽)에 쪽 폭의 절반만큼 쓸 수 있는 여백을 둔다. 앱 안에서만 보인다 */
  marginWriting?: boolean
  /** 깨끗이 보기(눈 단추): 내가 단 표시를 모두 감춘다 — 노트로 잇는 선도 같이 감춘다 */
  clean?: boolean
  /** 열린 노트 표시만 보기: 같은 색 창에 보이는 노트에 속한 형광펜·영역 메모만 보인다(보기 필터) */
  onlyOpenNotes?: boolean
  /** 이 PDF 의 책갈피 핀. 스크롤 막대 옆에 꽂혀 보인다 */
  pins?: readonly PdfBookmark[]
  /** 막대 옆 흐린 핀을 눌러 새 핀을 꽂는다(쪽, 쪽 안의 높이 비율, 기본 이름). 새 핀 id 를 돌려준다 */
  onAddPin?: (page: number, y: number, title: string) => string
  onUpdatePin?: (id: string, patch: PdfPinPatchInput) => void
  /** PDF 위 편집(글 상자·선) 덮개와 그 변경 */
  overlays?: readonly PdfOverlay[]
  onOverlayAdd?: (overlay: PdfOverlay) => void
  onOverlayUpdate?: (id: string, patch: OverlayPatch) => void
  onOverlayRemove?: (id: string) => void
  /** 핀을 꾹 눌러 끌어 옮겼다(쪽, 쪽 안의 높이 0–1). 새 id 를 돌려준다 */
  onMovePin?: (id: string, page: number, y: number) => string
  onRemovePin?: (id: string) => void
  /** 마지막 쪽 아래에 「쪽 추가」를 보인다(PDF 를 저장할 수 있을 때만 준다). 끝나면 부르는 쪽이 새로 그리게 한다 */
  onAddPage?: () => Promise<void>
  /** Vault 폴더: 그림 상자의 그림 파일을 두고 읽는 곳. 없으면(Vault 가 없으면) 그림을 넣을 수 없다 */
  vaultRoot?: string
  /** 붙여 넣은 그림을 받는가(이 칸이 마지막으로 만진 문서 칸일 때) */
  imagePasteActive?: boolean
  /** 도구줄의 「그림 넣기」가 부를 함수를 등록한다(주 칸만). 칸이 사라지면 null */
  onImageInserterChange?: (insert: ((files: File[]) => void) | null) => void
}

/** 메모 열 닫기·열기 단추: 오른쪽 반을 칠한 네모(오른쪽 패널) */
/** 상자를 아직 못 잰 최초 렌더에서는 둘 다 0 이다. pageLayout 이 그 경우를 방어한다. */
interface Measured {
  width: number
  height: number
}

/**
 * 한 PDF 문서의 스크롤 뷰. `.pane-body` 를 채우고 스스로 스크롤한다.
 *
 * 이 파일의 핵심 성질은 하나다 — **보이지 않는 페이지의 `<img>` 는 DOM 에
 * 없다.** 1,000쪽을 다 얹으면 웹뷰가 1,000개의 요청을 걸고 그만큼의 비트맵을
 * 들고 있게 되어, 문서를 여는 것만으로 메모리가 페이지 수에 비례해 늘어난다.
 * 그래서 전체 높이만큼의 빈 상자 하나로 스크롤 막대를 만들고, 그 위에
 * visibleRange 가 돌려준 페이지만 절대 위치로 얹는다.
 */
export function pageFitZoom(pageSize: readonly [number, number], viewport: Measured): number {
  if (viewport.width <= 0 || viewport.height <= 0) return 100
  const [pageWidth, pageHeight] = pageSize
  const widthFitHeight = (viewport.width * pageHeight) / pageWidth
  return Math.max(10, Math.min(100, Math.round((viewport.height / widthFitHeight) * 100)))
}

/** 쪽 높이를 창 높이에 맞춘 배율(폭 맞춤 = 100). 가로로 긴 쪽이면 100 을 넘어 옆으로 넘친다 */
export function pageHeightFitZoom(pageSize: readonly [number, number], viewport: Measured): number {
  if (viewport.width <= 0 || viewport.height <= 0) return 100
  const [pageWidth, pageHeight] = pageSize
  const widthFitHeight = (viewport.width * pageHeight) / pageWidth
  return Math.max(10, Math.round((viewport.height / widthFitHeight) * 100))
}

export function PdfPane({ docId, pageSizes, hasText, blank = false, title = 'PDF', zoomPercent = 100, zoomScale = 0, onPageChange, onVisibleRegions, pageRequest, onViewportChange, onZoomChange, onAnchorCreated, onPersistentHighlightCreated, onPersistentHighlightRemoved, persistentHighlights = [], highlightAnchor = null, aiPointer = null, onAiPointerDismiss, sourceHighlights = [], searchMatches = [], activeSearchMatchId = null, interactionMode = 'text', highlightColor, onInteractionModeChange, onHighlightColorChange, onSendToCanvas, onCopyWithSource, onSearchDocuments, onTranslateSelection, onSendTranslatedSelection, onLinkNavigate, onExternalLink, onPersistentHighlightUpdated, onPersistentHighlightsPatched, flashHighlightId = null, viewKey, onMovePin, overlays = [], onOverlayAdd, onOverlayUpdate, onOverlayRemove, searchJumpNonce = 0, searchAutoJump = true, spread = 'single', continuous = true, tone = 'none', rotation = 0, invert = false, primary = true, marginWriting = false, clean = false, onlyOpenNotes = false, pins = [], onAddPin, onUpdatePin, onRemovePin, onAddPage, vaultRoot, imagePasteActive = false, onImageInserterChange }: PdfPaneProps) {
  useAiPointerDismiss(aiPointer !== null, onAiPointerDismiss)
  useEffect(() => {
    // OCR 엔진(수십 MB)은 스캔 쪽을 열었고 OCR 이 켜져 있을 때만, 화면이 한가할 때 미리 띄운다.
    // 꺼 두면 영역을 처음 잡을 때 그제야 띄운다.
    if (hasText || blank || !getAppPrefs().ocr) return
    const warm = () => { void prewarmPdfTextDetector() }
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(warm, { timeout: 4000 })
      return () => window.cancelIdleCallback(handle)
    }
    const handle = window.setTimeout(warm, 1500)
    return () => window.clearTimeout(handle)
  }, [docId, hasText, blank])
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const [measured, setMeasured] = useState<Measured>({ width: 0, height: 0 })
  const [scrollTop, setScrollTop] = useState(0)
  // 큰 확대에서 보이는 타일만 받으려면 가로 위치도 안다
  const [scrollLeft, setScrollLeft] = useState(0)
  // PDF 창 위쪽 안쪽 여백. 페이지는 그만큼 내려와 있으니 메모 바 안쪽도 같이 내린다(선이 경계에서 어긋나지 않게)
  const paneInsetTopRef = useRef(0)
  const [paneInsetTop, setPaneInsetTop] = useState(0)
  const pendingLeftRef = useRef(0)
  const [pageIndexes, setPageIndexes] = useState<ReadonlyMap<number, PageTextIndex>>(new Map())
  const [anchors, setAnchors] = useState<ReadonlyMap<number, Anchor>>(new Map())
  const [pageLinks, setPageLinks] = useState<ReadonlyMap<number, readonly PdfLink[]>>(new Map())
  const [openHighlight, setOpenHighlight] = useState<{ id: string; point: { x: number; y: number } } | null>(null)
  // 형광펜 색·지우개는 도구줄의 형광펜 색 판과 같이 쓴다
  const [highlightTool, setHighlightTool] = useHighlightTool()
  const eraseHighlights = highlightTool.erase
  const selectedHighlightColor = highlightColor ?? highlightTool.color
  // 왼쪽 끌기로 고르면 생기는 새 메모(글을 써야 저장된다). 그동안 형광펜처럼 칠해 보인다
  const [draftMemo, setDraftMemo] = useState<PersistentPdfHighlight | null>(null)
  // 노트를 열지 않고 넣은 마지막 영역 캡처: 뒤늦게 온 OCR 글자를 채울 곳
  const silentCaptureRef = useRef<{ anchor: PersistentPdfHighlight['anchor']; id: string | null } | null>(null)
  // 박스 메모(PDF 쪽 위에 떠 있는 메모): 아직 저장 전인 새 박스, 글을 고치는 중인 박스
  // PDF 위 편집: 지금 도구·색·크기(이 창에서만 기억)
  const [overlayTool, setOverlayTool] = useOverlayTool()
  // 새로 만들 것의 서식: 도구마다 따로 기억(PDF·Markdown 같이)
  const [overlayStyle, patchOverlayStyle] = useToolStyle(overlayTool)
  // PDF 편집에서 고른 덮개(서식은 위 도구창에서 바꾼다)
  const [overlaySelectedId, setOverlaySelectedId] = useState<string | null>(null)
  // 서식 가져오기(스포이트) 중이면 쪽 위 클릭은 그 자리의 서식을 읽는다
  const formatSampling = useFormatSampling()
  useEffect(() => { if (interactionMode !== 'edit') setOverlaySelectedId(null) }, [interactionMode])
  // 박스 메모 서식 단추를 놓을 자리(위 도구창 안)
  const [boxFormatSlot, setBoxFormatSlot] = useState<HTMLDivElement | null>(null)
  const [draftBox, setDraftBox] = useState<PersistentPdfHighlight | null>(null)
  const [editingBoxId, setEditingBoxId] = useState<string | null>(null)
  const highlightsByPage = useMemo(() => {
    const grouped = new Map<number, { blockId: string; anchor: Anchor }[]>()
    for (const source of sourceHighlights) {
      if (source.anchor.docId !== docId) continue
      const pageHighlights = grouped.get(source.anchor.page) ?? []
      pageHighlights.push({ blockId: source.blockId, anchor: source.anchor })
      grouped.set(source.anchor.page, pageHighlights)
    }
    return grouped
  }, [docId, sourceHighlights])
  const searchHighlightsByPage = useMemo(() => {
    const grouped = new Map<number, { id: string; rects: Anchor['rects']; active: boolean }[]>()
    for (const match of searchMatches) {
      if (match.docId !== docId) continue
      const pageMatches = grouped.get(match.page) ?? []
      pageMatches.push({ id: match.id, rects: match.rects, active: match.id === activeSearchMatchId })
      grouped.set(match.page, pageMatches)
    }
    return grouped
  }, [activeSearchMatchId, docId, searchMatches])

  // 스크롤 이벤트를 프레임 단위로 합친다. 던지듯 스크롤하면 이벤트가
  // 프레임보다 자주 오고, 그때마다 상태를 바꾸면 중간에 스쳐 지나간
  // 페이지까지 요청이 걸린다. Rust 의 렌더 큐는 FIFO 에 취소가 없어서,
  // 이미 화면 밖으로 나간 페이지가 워커를 큐 대기 시간만큼 붙잡는다 —
  // 그동안 지금 보이는 페이지가 뒤에서 기다린다. 요청을 만드는 쪽에서
  // 줄이는 것이 유일하게 효과가 있는 자리다.
  const pendingScrollRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)
  const scrollDragRef = useRef<{ pointerId: number; startY: number; startScrollTop: number } | null>(null)

  useEffect(() => {
    return () => {
      const frame = frameRef.current
      if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    if (interactionMode !== 'highlight') setHighlightTool({ erase: false })
  }, [interactionMode])


  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const next = event.currentTarget.scrollTop
    pendingScrollRef.current = next
    pendingLeftRef.current = event.currentTarget.scrollLeft

    // rAF 가 없는 환경(일부 테스트 런너)에서는 합치지 않고 바로 반영한다.
    // 합치기는 성능을 위한 것이지 정확성을 위한 것이 아니므로 없어도 된다.
    if (typeof requestAnimationFrame !== 'function') {
      setScrollTop(next)
      setScrollLeft(pendingLeftRef.current)
      return
    }

    if (frameRef.current !== null) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      const pending = pendingScrollRef.current
      if (pending !== null) setScrollTop(pending)
      setScrollLeft(pendingLeftRef.current)
    })
  }

  // 상자 크기는 레이아웃 뒤에 읽어야 한다. useEffect 면 한 프레임 동안
  // 0 으로 그렸다가 고쳐 그리는 것이 눈에 보인다.
  useLayoutEffect(() => {
    const element = scrollerRef.current
    if (element === null) return

    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      onViewportChange?.({ width, height })
      // 같은 값이면 상태를 그대로 돌려줘 React 가 다시 그리지 않게 한다.
      // 구분선을 끄는 동안 ResizeObserver 가 프레임마다 불리는데, 여기서
      // 거르지 않으면 폭이 안 바뀌는 세로 드래그에도 전체가 다시 그려진다.
      setMeasured((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }

    measure()

    // jsdom 에는 ResizeObserver 가 없다. 최초 측정만으로도 테스트는 성립하므로
    // 없으면 조용히 지나간다 — 여기서 던지면 테스트가 화면을 못 그린다.
    if (typeof ResizeObserver === 'undefined') return

    const scheduler = createFrameScheduler(measure)
    // 패널 구분선을 끄는 동안은 폭 맞춤(쪽 전체 다시 배치·다시 그리기)을 드물게만 한다. 놓으면 바로 맞춘다
    let throttle: ReturnType<typeof setTimeout> | null = null
    const onResize = () => {
      if (!document.body.classList.contains('pane-resizing')) {
        scheduler.schedule()
        return
      }
      if (throttle !== null) return
      throttle = setTimeout(() => {
        throttle = null
        scheduler.schedule()
      }, RESIZE_THROTTLE_MS)
    }
    const onResizeEnd = () => {
      if (throttle !== null) clearTimeout(throttle)
      throttle = null
      scheduler.schedule()
    }
    const observer = new ResizeObserver(onResize)
    observer.observe(element)
    const frame = element.closest<HTMLElement>('.pane-frame')
    if (frame !== null) observer.observe(frame)
    window.addEventListener('iwae:pane-resize-end', onResizeEnd)
    return () => {
      observer.disconnect()
      scheduler.cancel()
      if (throttle !== null) clearTimeout(throttle)
      window.removeEventListener('iwae:pane-resize-end', onResizeEnd)
    }
  }, [onViewportChange])

  // 형광펜 메모는 같은 색 창의 메모 노트 탭이 카드로 보인다(노트 바는 없다). 이 창은 형광펜과 새 메모 초안을 맡는다
  const [activeMemoId, setActiveMemoId] = useState<string | null>(null)
  const memoAvailable = rotation === 0 && onPersistentHighlightUpdated !== undefined
  const [localFlashId, setLocalFlashId] = useState<string | null>(null)
  const noteApi = useMemoNoteApi()
  // 작업 공간: 이 창과 같은 색 창에 보이는 메모 노트(새 메모가 갈 곳, 「열린 노트 표시만 보기」), 가리키기 신호를 보내는 손
  const workspace = useWorkspaceLink()
  const { pane: paneId, channel: paneChannel } = usePaneChannel()
  /** 형광펜의 카드를 노트에서 보인다: 같은 색 창에 노트가 보이면 신호로, 아니면 그 메모의 노트를 옆에 열고 */
  const revealMemo = useRevealMemo()
  // 형광펜(노트에 든 메모)에 마우스를 올리면: 누를 때 움직일 같은 색 창에 윤곽
  const reportMemoHover = useMemoHoverReporter()
  const channelNotePaths = workspace.visibleNotePathsFor(paneId)
  const channelNotesKey = channelNotePaths.join('\n')
  /** 새 메모의 초안이 가는 노트(만드는 동안). 같은 색 창의 노트 탭이거나 옆에 막 연 노트다 */
  const [draftNotePath, setDraftNotePath] = useState<string | null>(null)
  const highlightById = useMemo(() => new Map(persistentHighlights.map((highlight) => [highlight.id, highlight])), [persistentHighlights])
  // 같은 색 창에 보이는 노트가 있을 때, 그 노트들에 없는 형광펜은 카드도 연결선도 없다: 설정에 따라 흐리게·숨기고, 올리면 어느 노트의 것인지 말한다
  // (같은 색 창에 보이는 노트가 없으면 모두 보통으로 그린다)
  const otherNotePref = useOtherNoteHighlights()
  const otherNote = useMemo(() => {
    if (otherNotePref === 'normal' || noteApi === null || channelNotePaths.length === 0) return null
    const inNote = new Set<string>(draftMemo === null ? [] : [draftMemo.id])
    for (const path of channelNotePaths) for (const block of noteApi.noteAt(path)?.blocks ?? []) for (const id of memoHighlightIds(block)) inNote.add(id)
    const labels = new Map<string, string>()
    const bodies = new Map<string, string>()
    for (const highlight of persistentHighlights) {
      if (highlight.anchor.docId !== docId || highlight.box !== undefined || inNote.has(highlight.id)) continue
      const path = noteApi.notesOf(highlight.id)[0]
      const noteTitle = path === undefined ? undefined : noteApi.entries.find((entry) => entry.path === path)?.title
      labels.set(highlight.id, noteTitle === undefined ? t('노트에 없는 메모') : t('다른 노트: {title}', { title: noteTitle }))
      // 둘째 줄: 그 메모의 글(없으면 줄을 두지 않는다)
      const body = otherNoteTipBody(highlight.note)
      if (body !== '') bodies.set(highlight.id, body)
    }
    return { mode: otherNotePref, labels, bodies }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- channelNotePaths 는 channelNotesKey 가 같으면 같은 내용이다
  }, [channelNotesKey, docId, draftMemo, noteApi, otherNotePref, persistentHighlights])
  // 열린 노트 표시만 보기: 같은 색 창에 보이는 노트에 속하지 않은 형광펜·영역 메모는 그리지도 누르지도 못하게 거른다(보기만 — 데이터는 그대로).
  // 만드는 중인 메모·방금 만든 형광펜·깜빡이는 것·고치는 중인 것은 늘 보인다. 노트 기능이 없는 쪽(noteApi 없음)은 거르지 않는다
  const [createdHere, setCreatedHere] = useState<ReadonlySet<string>>(() => new Set())
  // 이 칸에서 만든 형광펜은 노트에 담기기 전에도(메모 없는 형광펜은 끝내) 사라지지 않게 기억한다
  const reportCreated = (made: PersistentPdfHighlight) => {
    // 선택 레이어는 그 쪽의 형광펜만 알아서, 쪽을 옮긴 뒤 옛 자리 이름과 겹치는 것은 여기서 가려낸다
    const highlight = withUniqueHighlightId(persistentHighlights, made)
    setCreatedHere((ids) => (ids.has(highlight.id) ? ids : new Set(ids).add(highlight.id)))
    onPersistentHighlightCreated?.(highlight)
  }
  const shownHighlights = useMemo(() => {
    if (!onlyOpenNotes || noteApi === null) return persistentHighlights
    return filterToOpenNotes(persistentHighlights, {
      enabled: true,
      clean,
      tabPaths: channelNotePaths,
      notesOf: noteApi.notesOf,
      isExempt: (id) => id === draftMemo?.id || id === draftBox?.id || id === editingBoxId || id === flashHighlightId
        // 여기서 막 만든 것은 아직 어느 노트에도 들어가지 않은 동안만 봐준다(노트에 들어간 뒤에는 그 노트가 보여야 보인다)
        || (createdHere.has(id) && noteApi.notesOf(id).length === 0),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- channelNotePaths 는 channelNotesKey 가 같으면 같은 내용이다
  }, [channelNotesKey, clean, createdHere, draftBox, draftMemo, editingBoxId, flashHighlightId, noteApi, onlyOpenNotes, persistentHighlights])
  const persistentHighlightsByPage = useMemo(() => {
    const grouped = new Map<number, PersistentPdfHighlight[]>()
    for (const highlight of [...shownHighlights, ...(draftMemo === null ? [] : [draftMemo]), ...(draftBox === null ? [] : [draftBox])]) {
      if (highlight.anchor.docId !== docId) continue
      const pageHighlights = grouped.get(highlight.anchor.page) ?? []
      pageHighlights.push(highlight)
      grouped.set(highlight.anchor.page, pageHighlights)
    }
    return grouped
  }, [docId, draftBox, draftMemo, shownHighlights])
  useLayoutEffect(() => {
    const element = scrollerRef.current
    if (element === null || typeof getComputedStyle !== 'function') return
    const inset = Number.parseFloat(getComputedStyle(element).paddingTop) || 0
    paneInsetTopRef.current = inset
    if (inset !== paneInsetTop) setPaneInsetTop(inset)
  }, [measured.width, measured.height, paneInsetTop])
  // 100% 는 작업영역에 맞춘 폭이다. 양쪽 12px 는 페이지 그림자와 회색 작업영역이 실제로 보이는 최소 여백이고, 확대하면 자연스럽게 사라진다.
  const fittedWidth = Math.max(measured.width - PAGE_SIDE_GUTTER * 2, 0)
  const contentWidth = Math.max((fittedWidth * zoomPercent) / 100, 0)
  // 페이지를 가운데에 놓았을 때 페이지 왼쪽 끝
  const contentLeft = Math.max((measured.width - contentWidth) / 2, 0)
  // 스크롤 상자 안쪽 폭: 페이지가 창보다 넓어도 맨 오른쪽까지 간다
  const spacerWidth = Math.max(contentLeft + contentWidth, measured.width)

  // 90·270도 돌리면 배치에 쓰는 페이지 크기는 가로세로가 바뀐 것이다.
  const quarterTurned = rotation === 90 || rotation === 270
  const layoutSizes = useMemo(
    () => quarterTurned ? pageSizes.map(([width, height]) => [height, width] as const) : pageSizes,
    [pageSizes, quarterTurned],
  )
  // 여백 필기: 쪽 줄(한 장·두 장·세 장) 좌우 바깥에 쪽 폭 비율만큼 여백. 돌려 보는 동안에는 덮개 층이 없어 여백도 두지 않는다
  const marginFraction = marginFractionOf(marginWriting && rotation === 0)
  const columnCount = spreadColumns(spread)
  const rowPageWidth = pageWidthInRow(contentWidth, PAGE_GAP, columnCount, marginFraction)
  const sideMargin = rowPageWidth * marginFraction
  const rawBoxes = useMemo<SpreadBox[]>(() => {
    if (marginFraction === 0) {
      return spread !== 'single'
        ? layoutSpread(layoutSizes, contentWidth, PAGE_GAP, columnCount)
        : layoutPages(layoutSizes, contentWidth, PAGE_GAP).map((box) => ({ ...box, left: 0, width: contentWidth }))
    }
    // 쪽만 여백을 뺀 폭으로 놓고 줄 전체를 여백만큼 오른쪽으로 민다
    const rowWidth = rowPageWidth * columnCount + PAGE_GAP * (columnCount - 1)
    return layoutSpread(layoutSizes, rowWidth, PAGE_GAP, columnCount).map((box) => ({ ...box, left: box.left + sideMargin }))
  }, [columnCount, contentWidth, layoutSizes, marginFraction, rowPageWidth, sideMargin, spread])
  // 넘겨 보기: 지금 화면(한 쪽 또는 한 쌍)만 문서 맨 위에 놓고 나머지는 그리지 않는다
  const paged = !continuous
  const [pagedIndex, setPagedIndex] = useState(() => Math.max((pageRequest?.page ?? 1) - 1, 0))
  const unit = paged ? pageUnitAt(rawBoxes, pagedIndex) : null
  const unitTop = unit?.top ?? 0
  const boxes = useMemo(
    () => rawBoxes.map((box) => ({ ...box, top: box.top - unitTop + PAGE_GUTTER })),
    [rawBoxes, unitTop],
  )
  const continuousHeight = useMemo(
    () => (spread !== 'single' ? spreadHeight(rawBoxes) : totalHeight(rawBoxes, PAGE_GAP)) + PAGE_GUTTER,
    [rawBoxes, spread],
  )
  // 「쪽 추가」: 끝 쪽이 보일 때(넘겨 보기는 마지막 쪽 화면) 맨 아래에. 화면에서 돌린 보기에서는 놓지 않는다
  const showAddPage = onAddPage !== undefined && rotation === 0 && pageSizes.length > 0 && (unit === null || unit.last >= pageSizes.length - 1)
  const [addingPage, setAddingPage] = useState(false)
  const contentHeight = unit === null ? continuousHeight : unit.height + PAGE_GUTTER * 2
  const docHeight = contentHeight + (showAddPage ? ADD_PAGE_BAR : 0)
  // 넘긴 뒤 새 화면에서 어디를 보일까(위·아래 끝 또는 그 좌표)
  const pagedScrollRef = useRef<'top' | 'bottom' | number | null>(null)
  const goPaged = (index: number, where: 'top' | 'bottom' | number) => {
    pagedScrollRef.current = where
    setPagedIndex(Math.min(Math.max(index, 0), Math.max(pageSizes.length - 1, 0)))
  }

  // 배율은 렌더 중에 읽는다. 창을 배율이 다른 모니터로 옮기면 값이 바뀌지만
  // 그 순간 ResizeObserver 도 거의 항상 함께 불리므로 따로 구독하지 않는다.
  const ratio =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1
  // 여백이 있으면 쪽 한 장의 폭을 따른다(여백 폭까지 렌더하지 않는다)
  const renderWidth = renderWidthFor(marginFraction > 0 ? rowPageWidth : contentWidth, ratio)

  /** 쪽 좌우 여백 폭(px). 줄의 맨 왼쪽 쪽은 왼쪽, 줄의 마지막 쪽은 오른쪽(줄이 덜 찼으면 빈 칸까지)에 여백이 붙는다. 여백 필기를 끄면 0 */
  const marginsOf = (page: number): { marginLeft: number; marginRight: number } => {
    if (marginFraction === 0) return { marginLeft: 0, marginRight: 0 }
    const slot = page % columnCount
    const lastOfRow = slot === columnCount - 1 || page === pageSizes.length - 1
    return {
      marginLeft: slot === 0 ? sideMargin : 0,
      marginRight: lastOfRow ? sideMargin + (columnCount - 1 - slot) * (rowPageWidth + PAGE_GAP) : 0,
    }
  }

  /** 이 PDF 안의 메모로 옮기고 그 형광펜을 잠깐 깜빡인다 */
  const jumpToMemo = (highlight: PersistentPdfHighlight) => {
    if (highlight.anchor.docId !== docId) return
    const page = highlight.anchor.page
    const box = boxes[page]
    const pageSize = pageSizes[page]
    const element = scrollerRef.current
    if (box !== undefined && pageSize !== undefined && element !== null) {
      const rectTop = Math.min(...highlight.anchor.rects.map((rect) => rect.y)) * (box.width / pageSize[0])
      if (unit !== null && (page < unit.first || page > unit.last)) {
        // 넘겨 보기: 그 쪽으로 넘긴 뒤 메모 자리로(새 화면에서 그 쪽은 맨 위에 놓인다)
        goPaged(page, Math.max(PAGE_GUTTER + rectTop - measured.height / 3, 0))
      } else {
        element.scrollTo({ top: Math.max(box.top + rectTop - measured.height / 3, 0), behavior: 'smooth' })
      }
    }
    setActiveMemoId(highlight.id)
    setLocalFlashId(highlight.id)
    window.setTimeout(() => setLocalFlashId((current) => current === highlight.id ? null : current), 1400)
  }

  // 가리키기 신호: 같은 색 창에서 누른 메모(카드·원문)가 이 문서에 있으면 그 형광펜으로 굴려 가서 깜빡인다.
  // 탭이 막 열려 쪽 자리를 아직 모르면 자리가 잡힐 때까지 기다렸다 간다
  const [pendingPoint, setPendingPoint] = useState<PersistentPdfHighlight | null>(null)
  usePointSignalReceiver((signal) => {
    if (signal.target.kind !== 'memo') return false
    const highlight = highlightById.get(signal.target.memoId)
    if (highlight === undefined || highlight.anchor.docId !== docId) return false
    setPendingPoint(highlight)
    return true
  }, docId)
  useEffect(() => {
    if (pendingPoint === null || boxes[pendingPoint.anchor.page] === undefined || pageSizes[pendingPoint.anchor.page] === undefined || measured.height <= 0) return
    setPendingPoint(null)
    jumpToMemo(pendingPoint)
  })

  /**
   * 고른 것(글은 끌기, 표·그림은 Ctrl+끌기나 영역 선택 도구)에 새 메모를 만든다(설계 3.4).
   * 글 메모는 글을 써야 저장되고, 표·그림은 글 없이도 남는다. 새 메모는 같은 색 창에 보이는 메모 노트 탭으로 가고,
   * 보이는 노트가 없으면 글은 노트를 열지 않고 알리기만 하고(초안도 없다), 영역 캡처는 노트 끝에 조용히 넣는다.
   */
  const startDraftMemo = (selection: PdfExcerptSelection) => {
    // 메모에 원문을 더하는 중이면 고른 것을 그 메모의 원문으로
    const attach = getAttachRequest()
    if (attach !== null && interactionMode !== 'box') {
      attachSelection(selection, attach)
      return
    }
    // 박스 메모 모드: 글을 끌면 PDF 안에 선으로 이어진 박스가 생긴다(노트로 가지 않는다)
    if (interactionMode === 'box') {
      startDraftBox(selection)
      return
    }
    const region = selection.mode === 'region'
    // 조용히 넣은 영역 캡처의 OCR 글자가 뒤늦게 왔다: 새로 넣지 않고 그 형광펜의 원문에 채운다
    const silent = silentCaptureRef.current
    if (region && silent !== null && silent.anchor.quote.trim() === '' && selection.anchor.quote.trim() !== ''
      && selection.anchor.page === silent.anchor.page && JSON.stringify(selection.anchor.rects) === JSON.stringify(silent.anchor.rects)) {
      silent.anchor = { ...silent.anchor, quote: selection.anchor.quote }
      if (silent.id !== null) onPersistentHighlightUpdated?.(silent.id, { anchor: silent.anchor })
      return
    }
    if (!memoAvailable) return
    // 손 도구는 글을 골라 복사만 한다(노트로 보내지 않는다)
    if (interactionMode !== 'text' && !(interactionMode === 'lasso' && region)) return
    if (!region && selection.anchor.quote.trim() === '') return
    const pageSize = pageSizes[selection.anchor.page]
    const highlight = createPersistentPdfHighlightAmong(persistentHighlights, selection.anchor, selectedHighlightColor, {
      kind: region ? 'region' : undefined,
      pageSize: region ? pageSize : undefined,
      createdAt: new Date().toISOString(),
      source: 'iwae',
    })
    // 이미 칠한 곳과 겹치면 새로 칠하지 않는다(형광펜 안에 또 형광펜 금지) — 그 메모를 노트에서 보인다
    const rectsOverlap = (left: readonly { x: number; y: number; w: number; h: number }[], right: readonly { x: number; y: number; w: number; h: number }[]) =>
      left.some((a) => right.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))
    // 같은 자리는 id 가 아니라 지금 자리로 찾는다(쪽을 옮긴 뒤에는 옛 자리 이름을 가진 다른 형광펜이 있을 수 있다)
    const existing = persistentHighlights.find((item) => highlightSpotId(item) === highlightSpotId(highlight))
      ?? persistentHighlights.find((item) => item.anchor.docId === docId && item.anchor.page === selection.anchor.page && (
        !region && item.kind !== 'region'
          ? item.anchor.charRange[0] < selection.anchor.charRange[1] && selection.anchor.charRange[0] < item.anchor.charRange[1]
          : rectsOverlap(item.anchor.rects, selection.anchor.rects)))
    if (existing !== undefined) {
      // 고르기만 해서는 노트를 열지 않는다: 그 메모를 받을 노트가 안 보이면 알리기만 한다(고른 글은 그대로 둔다)
      if (!noteVisibleFor(workspace, paneId, paneChannel, existing.id)) {
        announceNoOpenNote(docId)
        return
      }
      setDraftMemo(null)
      clearPageSelection(selection.anchor.page)
      showInNote(existing.id)
      return
    }
    const fresh = draftMemo?.id !== highlight.id
    const begin = (path: string) => {
      setDraftNotePath(path)
      if (fresh) markFreshHighlight(highlight.id)
      setCreatedHere((ids) => (ids.has(highlight.id) ? ids : new Set(ids).add(highlight.id)))
      // 같은 자리를 다시 받으면(스캔 영역의 OCR 글자가 뒤늦게 온 경우) 원문 글만 바꿔 끼운다
      setDraftMemo((current) => current?.id === highlight.id ? (current.anchor.quote === highlight.anchor.quote ? current : { ...current, anchor: { ...current.anchor, quote: highlight.anchor.quote } }) : highlight)
    }
    const routedPath = workspace.memoNoteTargetFor(paneId)
    if (routedPath !== null) begin(routedPath)
    // 영역 캡처는 보이는 노트가 없으면 노트를 열지 않고 조용히 넣는다. 고른 글은 노트를 열지 않고 알리기만 한다(칠하지도 않는다)
    else if (region) void captureSilently(highlight, selection.anchor.page)
    else announceNoOpenNote(docId)
  }

  /** 영역 캡처를 노트를 열지 않고 넣고 알린다(보이는 같은 색 노트가 없을 때): 노트 끝에 캡션 없는 메모 블록. 노트를 못 구하면 아무것도 남기지 않는다 */
  const captureSilently = async (highlight: PersistentPdfHighlight, page: number) => {
    clearPageSelection(page)
    const capture = { anchor: highlight.anchor, id: null as string | null }
    silentCaptureRef.current = capture
    const notePath = noteApi === null ? null : await workspace.resolveNoteFor(paneId)
    if (noteApi === null || notePath === null) {
      announceAction(t('캡처를 넣을 노트가 없습니다'))
      return
    }
    // 노트를 구하는 사이 OCR 글자가 왔으면 함께 넣는다
    const made = withUniqueHighlightId(persistentHighlights, updatePersistentPdfHighlight(highlight, { note: '', noteHtml: '', anchor: capture.anchor }))
    capture.id = made.id
    markFreshHighlight(made.id)
    reportCreated(made)
    noteApi.updateNoteAt(notePath, (note) => insertBlock(note, memoBlock(made.id), note.blocks.length))
    notifyMemoArrival(workspace, paneId, notePath, 'region', page + 1)
    const shortcut = shortcutText('toggleNoteBeside')
    const name = workspace.memoNoteTitleOf?.(notePath) ?? memoNoteTitleOf(notePath)
    announceAction(shortcut === undefined ? t('캡처를 「{note}」 노트에 넣었습니다', { note: name }) : t('캡처를 「{note}」 노트에 넣었습니다. {keys} 키로 노트를 엽니다', { note: name, keys: shortcut }))
  }

  /** 박스 메모 모드에서 고른 글: 이미 박스가 있으면 그 박스를 열고, 아니면 여백에 새 박스(글을 써야 저장된다) */
  const startDraftBox = (selection: PdfExcerptSelection) => {
    if (selection.mode === 'region' || selection.anchor.quote.trim() === '' || rotation !== 0) return
    const page = selection.anchor.page
    const pageSize = pageSizes[page]
    if (pageSize === undefined) return
    const overlapping = persistentHighlights.find((item) => item.anchor.docId === docId && item.anchor.page === page && item.kind !== 'region'
      && item.anchor.charRange[0] < selection.anchor.charRange[1] && selection.anchor.charRange[0] < item.anchor.charRange[1])
    if (overlapping !== undefined) {
      clearPageSelection(page)
      if (overlapping.box !== undefined) setEditingBoxId(overlapping.id)
      else announceAction(t('이미 메모를 단 글입니다. 박스 메모는 칠하지 않은 글에 만듭니다'))
      return
    }
    const textRects = (pageIndexes.get(page)?.chars ?? []).filter((char) => char.w > 0 && char.h > 0).map((char) => ({ x: char.x, y: char.y, w: char.w, h: char.h }))
    const box = placeBoxMemo(pageSize, selection.anchor.rects, textRects, BOX_DEFAULT_WIDTH)
    const created = createPersistentPdfHighlightAmong(persistentHighlights, selection.anchor, selectedHighlightColor, { createdAt: new Date().toISOString(), source: 'iwae' })
    setDraftMemo(null)
    setDraftBox({ ...created, box })
    setEditingBoxId(created.id)
    clearPageSelection(page)
  }
  /** 박스 메모 저장: 새 박스는 글이 있어야 남는다. 지우는 글이면 박스도 함께 거둔다 */
  const saveBoxMemo = (id: string, content: MemoContent) => {
    if (draftBox !== null && id === draftBox.id) {
      const draft = draftBox
      setDraftBox(null)
      if (content.text.trim() === '') return
      reportCreated(updatePersistentPdfHighlight(draft, { note: content.text, noteHtml: content.html }))
      return
    }
    onPersistentHighlightUpdated?.(id, { note: content.text, noteHtml: content.html })
  }

  /**
   * 이 형광펜의 카드를 노트에서 보인다: 이미 어느 노트에 있으면 그 카드를(같은 색 창에 노트가 안 보이면 그 노트를 옆에 열어),
   * 어느 노트에도 없으면 같은 색 창에 보이는 노트(없으면 옆에 연 노트) 끝에 카드로 넣는다
   */
  const showInNote = (highlightId: string) => {
    if (noteApi === null) return
    if (noteApi.notesOf(highlightId).length > 0) {
      revealMemo(highlightId)
      return
    }
    const add = (path: string) => {
      noteApi.updateNoteAt(path, (note) => insertBlock(note, memoBlock(highlightId), note.blocks.length))
      const made = persistentHighlights.find((item) => item.id === highlightId)
      notifyMemoArrival(workspace, paneId, path, made?.kind === 'region' ? 'region' : 'memo', made === undefined ? null : made.anchor.page + 1)
      revealMemo(highlightId)
    }
    const routed = workspace.memoNoteTargetFor(paneId)
    if (routed !== null) add(routed)
    else void workspace.openNoteBeside(paneId).then((path) => { if (path !== null) add(path) })
  }

  // 메모로 바꾼(또는 그만둔) 선택은 지운다. SelectionLayer 가 이 값이 바뀌면 고른 것과 작업 메뉴를 내린다
  const [selectionResetKey, setSelectionResetKey] = useState(0)
  const clearPageSelection = (page: number) => {
    setSelectionResetKey((key) => key + 1)
    setAnchors((previous) => {
      if (!previous.has(page)) return previous
      const next = new Map(previous)
      next.delete(page)
      return next
    })
    onAnchorCreated?.(null)
  }

  /** 고른 것을 노트 카드(request)의 원문으로 단다. 이미 칠한 곳이면 그 형광펜을 단다 */
  const attachSelection = (selection: PdfExcerptSelection, request: AttachRequest) => {
    const region = selection.mode === 'region'
    if (!region && selection.anchor.quote.trim() === '') return
    const highlight = createPersistentPdfHighlightAmong(persistentHighlights, selection.anchor, selectedHighlightColor, {
      kind: region ? 'region' : undefined,
      pageSize: region ? pageSizes[selection.anchor.page] : undefined,
      createdAt: new Date().toISOString(),
      source: 'iwae',
    })
    const existing = persistentHighlights.find((item) => highlightSpotId(item) === highlightSpotId(highlight))
    if (existing === undefined) reportCreated(highlight)
    noteApi?.updateNoteAt(request.path, (note) => addMemoRef(note, request.key, existing?.id ?? highlight.id))
    setAttachRequest(null)
    clearPageSelection(selection.anchor.page)
    announceAction(t('메모에 원문을 더했습니다'))
  }
  const cancelDraftMemo = () => {
    if (draftMemo !== null) clearPageSelection(draftMemo.anchor.page)
    setDraftMemo(null)
    setDraftNotePath(null)
  }
  /**
   * 메모 노트 탭에서 쓰던 새 메모를 저장한다: 글이 비면 칠한 것도 함께 사라지고,
   * 표·그림은 글 없이도 남는다. index 는 노트 탭이 정한 끼울 자리
   */
  const saveRoutedDraft = (content: MemoContent, ticket: MemoTicket | undefined, index: number) => {
    const draft = draftMemo
    const path = draftNotePath
    if (draft === null || path === null || noteApi === null) return
    setDraftMemo(null)
    setDraftNotePath(null)
    clearPageSelection(draft.anchor.page)
    if (content.text.trim() === '' && draft.kind !== 'region') return
    reportCreated(updatePersistentPdfHighlight(draft, { note: content.text, noteHtml: content.html }))
    const insert = (note: MemoNote) => insertBlock(note, memoBlock(draft.id, ticket), index)
    noteApi.updateNoteAt(path, insert)
    notifyMemoArrival(workspace, paneId, path, draft.kind === 'region' ? 'region' : 'memo', draft.anchor.page + 1)
  }
  usePublishRoutedMemoDraft(draftMemo, draftNotePath, {
    save: saveRoutedDraft,
    cancel: cancelDraftMemo,
    patch: (patch) => { if (draftMemo !== null) setDraftMemo(updatePersistentPdfHighlight(draftMemo, patch)) },
  })

  const [start, end] = unit !== null ? [unit.first, unit.last] : visibleRange(boxes, scrollTop, measured.height, OVERSCAN)
  // 지금 보는 쪽: 맨 위에 걸친 앞쪽의 꼬리가 아니라 화면에서 가장 넓은 쪽
  const currentPage = unit !== null ? unit.first : dominantPage(boxes, scrollTop, measured.height)
  const visibleStartRef = useRef(currentPage)
  visibleStartRef.current = currentPage

  // ---------- 그림 상자: 붙여 넣기 · 끌어 놓기 · 도구줄 「그림 넣기」 ----------
  const imageVault = useMemo(() => (vaultRoot === undefined ? null : { root: vaultRoot }), [vaultRoot])
  const loadImage = useMemo(() => (imageVault === null ? undefined : (src: string) => loadPdfImageUrl(imageVault, src)), [imageVault])
  /** 그림 파일들을 저장하고 그림 상자로 쪽에 놓는다. at 이 있으면 그 화면 점(끌어 놓기), 없으면 지금 보는 쪽의 보이는 부분 가운데 */
  const insertImages = async (files: readonly File[], at?: { readonly clientX: number; readonly clientY: number }) => {
    if (files.length === 0 || onOverlayAdd === undefined) return
    if (imageVault === null) {
      announceAction(t('그림을 붙여 넣으려면 Vault 안의 PDF를 여세요.'))
      return
    }
    if (rotation !== 0) {
      announceAction(t('돌려 본 화면에서는 그림을 넣을 수 없습니다. 회전을 되돌려 주세요.'))
      return
    }
    const stored: StoredImage[] = []
    let problem: 'too-large' | 'unsupported' | null = null
    let failure: string | null = null
    for (const file of files) {
      try {
        if (file.size > MAX_PDF_IMAGE_BYTES) throw new PdfImageError('too-large')
        const bytes = new Uint8Array(await file.arrayBuffer())
        const saved = await storePdfImage(imageVault, bytes)
        const natural = await readImageSize(bytes, saved.type)
        // 크기를 못 읽는 그림(드문 경우)은 쪽 폭의 절반쯤 되는 네모로 놓는다
        stored.push({ src: saved.src, type: saved.type, natural: natural ?? { w: 640, h: 480 } })
      } catch (error) {
        if (error instanceof PdfImageError) problem ??= error.problem
        else failure ??= error instanceof Error ? error.message : String(error)
      }
    }
    if (problem !== null) announceAction(imageProblemMessage(problem))
    else if (failure !== null) announceAction(t('그림을 저장하지 못했습니다: {error}', { error: failure }))
    if (stored.length === 0) return
    // 놓을 쪽: 끌어 놓은 점 아래의 쪽, 아니면 지금 보는 쪽
    const spacer = scrollerRef.current?.querySelector('.pdf-spacer')?.getBoundingClientRect()
    const hit = at === undefined || spacer === undefined ? null : pageHitAtPoint(boxes, contentLeft, pageSizes, at.clientX - spacer.left, at.clientY - spacer.top)
    const page = hit?.page ?? Math.min(visibleStartRef.current, pageSizes.length - 1)
    const size = pageSizes[page]
    const box = boxes[page]
    if (size === undefined || box === undefined || size[0] <= 0) return
    const scale = box.width / size[0]
    const scrollNow = scrollerRef.current?.scrollTop ?? scrollTop
    const placement: ImagePlacement = hit !== null
      ? { kind: 'point', page, point: hit.point }
      : { kind: 'view', page, visible: { top: (scrollNow - box.top) / scale, bottom: (scrollNow + measured.height - box.top) / scale } }
    const made = buildImageBoxes(stored, placement, { width: size[0], height: size[1] })
    for (const item of made) onOverlayAdd(item)
    // 만든 그림을 고른 채로 둔다: 글 도구(옮기기·크기 바꾸기)로 편집 모드를 켠다
    setOverlayTool('text')
    onInteractionModeChange?.('edit')
    setOverlaySelectedId(made[made.length - 1]!.id)
  }
  const insertImagesRef = useRef(insertImages)
  insertImagesRef.current = insertImages
  useImagePaste(imagePasteActive && primary, (files) => { void insertImagesRef.current(files) })
  useEffect(() => {
    if (!primary || onImageInserterChange === undefined) return undefined
    onImageInserterChange((files) => { void insertImagesRef.current(files) })
    return () => onImageInserterChange(null)
  }, [primary, onImageInserterChange])
  // 탐색기에서 끌어 놓은 그림 파일(앱이 놓은 점 아래의 이 칸에 알려 준다)
  useEffect(() => {
    const element = scrollerRef.current
    if (element === null) return undefined
    const onDropPaths = (event: Event) => {
      const detail = (event as CustomEvent<PdfImageDropDetail>).detail
      void (async () => {
        try {
          const { readFile } = await import('@tauri-apps/plugin-fs')
          const files = await Promise.all(detail.paths.map(async (path) => new File([await readFile(path) as BlobPart], path.split(/[\\/]/u).pop() ?? 'image')))
          await insertImagesRef.current(files, { clientX: detail.point.x, clientY: detail.point.y })
        } catch (error) {
          announceAction(t('그림을 저장하지 못했습니다: {error}', { error: error instanceof Error ? error.message : String(error) }))
        }
      })()
    }
    element.addEventListener(PDF_IMAGE_DROP_EVENT, onDropPaths)
    return () => element.removeEventListener(PDF_IMAGE_DROP_EVENT, onDropPaths)
  }, [])

  // ---------- 연결선: 보이는 형광펜의 사각형을 작업 공간 층에 내놓는다(workspaceLinks) ----------
  // 읽기만 하는 measure 를 등록해 두고, 그릴 때마다 층을 깨운다. 층은 프레임마다 한 번 모두 읽고 짝을 맞춘다.
  // 이웃한 같은 색 메모 노트 창이 없으면 층이 재지 않는다(등록만 있고 비용은 없다)
  const linkSourceRef = useRef({ rotation, boxes, pageSizes, contentLeft, scrollTop, scrollLeft, paneInsetTop, start, end, byPage: persistentHighlightsByPage, activeIds: [] as readonly string[] })
  linkSourceRef.current = {
    rotation, boxes, pageSizes, contentLeft, scrollTop, scrollLeft, paneInsetTop, start, end, byPage: persistentHighlightsByPage,
    activeIds: [activeMemoId, localFlashId, flashHighlightId, draftMemo?.id ?? null].filter((id): id is string => id !== null),
  }
  useLayoutEffect(() => {
    if (paneId === null || !primary) return undefined
    const measure = (): PaneLinkSnapshot | null => {
      const scroller = scrollerRef.current
      if (scroller === null) return null
      const source = linkSourceRef.current
      const body = scroller.getBoundingClientRect()
      // 쪽 편집 화면이 이 칸을 덮고 있으면 이을 형광펜이 보이지 않는다(노트와 이어진 사이인 것은 그대로다)
      const covered = scroller.closest('.pane-focus-scope')?.querySelector(':scope > .page-edit-backdrop') != null
      const frame = (scroller.closest<HTMLElement>('.pane-grid-body, .pane') ?? scroller).getBoundingClientRect()
      const items: LinkItem[] = []
      // 화면에 보이는 쪽(앞뒤 여유 포함)의 형광펜만 훑는다 — 메모가 1,000 개여도 쪽 몇 장 분량
      for (let page = source.start; page <= source.end && !covered; page += 1) {
        const marks = source.byPage.get(page)
        const box = source.boxes[page]
        const pageSize = source.pageSizes[page]
        if (marks === undefined || box === undefined || pageSize === undefined || pageSize[0] <= 0) continue
        // 돌려 보는 중이면 사각형도 돌린 쪽 기준으로
        const scale = box.width / (source.rotation === 90 || source.rotation === 270 ? pageSize[1] : pageSize[0])
        for (const highlight of marks) {
          const rects = highlight.anchor.rects.map((rect) => rotateRect(rect, source.rotation, pageSize))
          if (rects.length === 0) continue
          const firstTop = Math.min(...rects.map((rect) => rect.y))
          const firstLine = rects.filter((rect) => rect.y < firstTop + 2)
          const outset = highlight.kind === 'region' ? 4 : 0
          const markLeft = Math.min(...firstLine.map((rect) => rect.x)) - outset
          const markRight = Math.max(...firstLine.map((rect) => rect.x + rect.w)) + outset
          const markBottom = Math.max(...firstLine.map((rect) => rect.y + rect.h))
          // 글: 첫 줄 위 가장자리에서 나온다(같은 줄 뒷글자를 가로지르지 않게). 영역: 위 꺾쇠 근처
          const y = body.top + box.top + firstTop * scale - source.scrollTop + source.paneInsetTop + (highlight.kind === 'region' ? 8 : -1.5)
          if (y < body.top || y > body.bottom) continue
          const originX = body.left + source.contentLeft + box.left - source.scrollLeft
          items.push({
            id: highlight.id,
            color: highlight.color,
            y,
            rect: {
              left: originX + markLeft * scale,
              right: originX + markRight * scale,
              top: body.top + box.top + firstTop * scale - source.scrollTop + source.paneInsetTop,
              bottom: body.top + box.top + markBottom * scale - source.scrollTop + source.paneInsetTop,
            },
          })
        }
      }
      // 이웃한 캔버스 블록의 출처 자리(이어진 메모가 없는 블록은 이 자리와 잇는다)
      items.push(...sourceTargetItems(scroller, 'data-pdf-source-target', body))
      return {
        frame: { left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom },
        body: { left: body.left, top: body.top, right: body.right, bottom: body.bottom },
        items,
        activeIds: source.activeIds,
      }
    }
    return registerPaneLinks({ pane: paneId, role: 'document', channel: paneChannel, docId }, measure)
  }, [paneId, paneChannel, primary, docId])
  // 스크롤·확대·창 크기로 이 화면이 다시 그려질 때마다 같은 프레임 안에서 층을 맞춘다(한 프레임 늦지 않게)
  useLayoutEffect(() => { flushPaneLinks() })

  // 넘긴 화면이 그려지면 정해 둔 자리로 스크롤한다
  useLayoutEffect(() => {
    const where = pagedScrollRef.current
    const element = scrollerRef.current
    if (where === null || element === null) return
    pagedScrollRef.current = null
    const top = where === 'top' ? 0 : where === 'bottom' ? element.scrollHeight : where
    element.scrollTop = top
    setScrollTop(element.scrollTop)
  }, [pagedIndex])
  // 연속 ↔ 넘겨 보기를 바꿔도 보던 쪽을 그대로 둔다
  const pagedBeforeRef = useRef(paged)
  useLayoutEffect(() => {
    if (pagedBeforeRef.current === paged) return
    pagedBeforeRef.current = paged
    const element = scrollerRef.current
    if (paged) {
      goPaged(visibleStartRef.current, 'top')
      return
    }
    const box = boxes[pagedIndex]
    if (element === null || box === undefined) return
    element.scrollTop = Math.max(box.top - PAGE_GUTTER, 0)
    setScrollTop(element.scrollTop)
  }, [paged])

  useEffect(() => {
    if (boxes.length === 0 || end < start) return
    const pages: number[] = []
    for (let page = Math.max(0, start - PREVIEW_PREFETCH); page <= Math.min(boxes.length - 1, end + PREVIEW_PREFETCH); page++) pages.push(page)
    const timer = window.setTimeout(() => prefetchPreviews(docId, pages), PREVIEW_PREFETCH_IDLE_MS)
    return () => window.clearTimeout(timer)
  }, [boxes.length, docId, end, start])

  // 검색 결과로 갈 때: 쪽 맨 위가 아니라 찾은 글자가 보이게 옮긴다(위아래·좌우 모두). 이미 보이면 그대로 둔다.
  // 예전에는 쪽 맨 위로만 가서, 쪽이 화면보다 길거나 확대했을 때 찾은 글자가 화면 밖에 남았다
  const searchJumpRef = useRef<string | null>(null)
  useEffect(() => {
    const jumpKey = `${activeSearchMatchId}:${searchJumpNonce}`
    if (!primary || activeSearchMatchId === null || searchJumpRef.current === jumpKey) return
    const match = searchMatches.find((candidate) => candidate.id === activeSearchMatchId && candidate.docId === docId)
    const element = scrollerRef.current
    if (match === undefined || element === null || contentWidth <= 0 || match.rects.length === 0) return
    // 사람이 시키지 않았으면 읽던 자리를 둔다(본 것으로 적어 두어 뒤늦게 튀지 않게)
    if (!searchAutoJump) {
      searchJumpRef.current = jumpKey
      return
    }
    if (unit !== null && (match.page < unit.first || match.page > unit.last)) {
      const size = pageSizes[match.page]
      const rawBox = rawBoxes[match.page]
      const top = size === undefined || rawBox === undefined ? 0 : Math.min(...match.rects.map((rect) => rect.y)) * (rawBox.width / size[0])
      searchJumpRef.current = jumpKey
      goPaged(match.page, Math.max(PAGE_GUTTER + top - measured.height / 3, 0))
      return
    }
    const box = boxes[match.page]
    const size = pageSizes[match.page]
    if (box === undefined || size === undefined) return
    searchJumpRef.current = jumpKey
    const scale = box.width / size[0]
    const top = box.top + Math.min(...match.rects.map((rect) => rect.y)) * scale
    const bottom = box.top + Math.max(...match.rects.map((rect) => rect.y + rect.h)) * scale
    const left = contentLeft + box.left + Math.min(...match.rects.map((rect) => rect.x)) * scale
    const right = contentLeft + box.left + Math.max(...match.rects.map((rect) => rect.x + rect.w)) * scale
    const margin = 24
    if (top < element.scrollTop + margin || bottom > element.scrollTop + element.clientHeight - margin) {
      element.scrollTop = Math.max(top - element.clientHeight / 3, 0)
    }
    if (left < element.scrollLeft + margin || right > element.scrollLeft + element.clientWidth - margin) {
      element.scrollLeft = Math.max(left - element.clientWidth / 3, 0)
    }
    setScrollTop(element.scrollTop)
    setScrollLeft(element.scrollLeft)
  }, [activeSearchMatchId, boxes, contentLeft, contentWidth, docId, pageSizes, primary, searchAutoJump, searchJumpNonce, searchMatches])

  // 쪽 이동 요청은 한 번만 처리한다. 예전에는 배치(boxes)가 바뀔 때마다 다시 돌아서, 확대·축소나
  // 패널 폭을 바꾸면 마지막으로 이동했던 쪽 맨 위로 튀었다.
  const handledPageRequestRef = useRef<{ page: number; nonce: number } | null>(null)
  useEffect(() => {
    if (pageRequest === undefined || handledPageRequestRef.current === pageRequest) return
    const box = boxes[pageRequest.page - 1]
    const element = scrollerRef.current
    // 아직 상자를 못 쟀으면(폭 0) 잰 뒤에 처리한다
    if (box === undefined || element === null || contentWidth <= 0) return
    const firstRequest = handledPageRequestRef.current === null
    handledPageRequestRef.current = pageRequest
    // 다른 탭에서 돌아왔다: 요청이 그때 그대로면 떠날 때의 자리(쪽 안의 높이까지)로 간다
    const saved = firstRequest && viewKey !== undefined ? savedPdfScrolls.get(viewKey) : undefined
    if (saved !== undefined && saved.request?.page === pageRequest.page && saved.request.nonce === pageRequest.nonce) {
      const savedBox = boxes[saved.page]
      if (savedBox !== undefined) {
        if (paged) {
          goPaged(saved.page, 'top')
          return
        }
        const top = Math.max(0, savedBox.top + saved.fractionY * savedBox.height)
        element.scrollTop = top
        element.scrollLeft = saved.scrollLeft
        setScrollTop(element.scrollTop)
        setScrollLeft(element.scrollLeft)
        return
      }
    }
    if (paged) {
      goPaged(pageRequest.page - 1, 'top')
      return
    }
    // 1쪽의 box.top 은 첫 페이지 위 여백이다. 그 값으로 스크롤하면 여백은
    // 문서 높이에는 있으면서 처음 화면에서는 사라진다. 1쪽은 문서 맨 위로,
    // 나머지만 페이지 시작점으로 이동한다.
    const targetTop = pageRequest.page === 1 ? 0 : box.top
    element.scrollTop = targetTop
    setScrollTop(targetTop)
  }, [boxes, contentWidth, pageRequest])

  // 화면에 보이는 쪽 부분을 알린다(왼쪽 바 미리보기의 「보고 있는 곳」 사각형)
  useEffect(() => {
    if (onVisibleRegions === undefined) return
    if (rotation !== 0) {
      onVisibleRegions(null)
      return
    }
    // 쪽은 스크롤 상자의 위 안쪽 여백(paneInsetTop) 아래에서 시작한다
    onVisibleRegions(visibleRegions(
      boxes.map((box) => ({ ...box, left: box.left + contentLeft })),
      { left: scrollLeft, top: scrollTop - paneInsetTop, width: measured.width, height: measured.height },
    ))
  }, [boxes, contentLeft, measured.height, measured.width, onVisibleRegions, paneInsetTop, rotation, scrollLeft, scrollTop])
  useEffect(() => () => onVisibleRegions?.(null), [onVisibleRegions])
  // 지금 자리를 적어 둔다(첫 이동을 처리한 뒤부터 — 그 전의 0 으로 덮지 않게)
  useEffect(() => {
    if (viewKey === undefined || handledPageRequestRef.current === null || boxes.length === 0) return
    let index = unit !== null ? unit.first : boxes.findIndex((box) => box.top + box.height > scrollTop)
    if (index < 0) index = boxes.length - 1
    const box = boxes[index]
    if (box === undefined) return
    const fractionY = unit !== null || box.height <= 0 ? 0 : Math.min(Math.max((scrollTop - box.top) / box.height, -1), 1)
    savedPdfScrolls.delete(viewKey)
    savedPdfScrolls.set(viewKey, { page: index, fractionY, scrollLeft, request: handledPageRequestRef.current })
    if (savedPdfScrolls.size > SAVED_PDF_SCROLL_LIMIT) {
      const oldest = savedPdfScrolls.keys().next().value
      if (oldest !== undefined) savedPdfScrolls.delete(oldest)
    }
  }, [boxes, scrollLeft, scrollTop, unit, viewKey])

  // 확대·축소(또는 패널 폭)나 한 줄의 쪽 수(한 장 ↔ 두·세 장)로 배치가 바뀌면 보던 자리를 그대로 둔다.
  // Ctrl+휠이면 마우스 밑, 아니면 화면 가운데의 문서 지점(그 쪽 안의 같은 비율 자리)이 같은 화면 위치에 남도록
  // 그리기 전에(useLayoutEffect) 스크롤을 옮긴다. 쪽 수만 바뀔 때는 폭이 그대로라 예전에는 건너뛰어 자리를 잃었다.
  const zoomAnchorRef = useRef<{ x: number; y: number } | null>(null)
  const previousLayoutRef = useRef<{ boxes: readonly SpreadBox[]; contentWidth: number; contentLeft: number; spread: PdfSpread; marginFraction: number; rotation: PdfRotation } | null>(null)
  useLayoutEffect(() => {
    const previous = previousLayoutRef.current
    previousLayoutRef.current = { boxes, contentWidth, contentLeft, spread, marginFraction, rotation }
    const element = scrollerRef.current
    const anchor = zoomAnchorRef.current ?? { x: measured.width / 2, y: measured.height / 2 }
    zoomAnchorRef.current = null
    if (
      previous === null || element === null || previous.contentWidth <= 0 || contentWidth <= 0
      // 여백 필기를 켜고 끄면 칸 폭은 그대로인데 쪽 폭이 바뀐다 — 그때도 보던 자리를 지킨다
      || (previous.contentWidth === contentWidth && previous.spread === spread && previous.marginFraction === marginFraction && previous.rotation === rotation)
      || previous.boxes.length !== boxes.length || boxes.length === 0
    ) return
    // 바뀌기 전 자리는 마지막으로 기억한 스크롤 값으로 잰다. element.scrollTop 은 이미 새(더 짧아진) 문서 높이에
    // 맞춰 잘려 있을 수 있다(한 장 → 세 장이면 문서가 1/3 로 줄어 끝으로 붙거나 맨 위로 간다).
    // 다음 프레임에 반영될 스크롤이 남아 있으면 그것이 더 새 값이다.
    const framePending = frameRef.current !== null && pendingScrollRef.current !== null
    const oldY = (framePending ? pendingScrollRef.current! : scrollTop) + anchor.y
    const oldX = (framePending ? pendingLeftRef.current : scrollLeft) + anchor.x - previous.contentLeft
    // 돌리면 쪽의 가로세로가 바뀐다: 읽던 쪽(화면에서 가장 넓은 쪽)의 맨 위로
    if (previous.rotation !== rotation) {
      const read = boxes[dominantPage(previous.boxes, oldY - anchor.y, measured.height)]
      if (read === undefined) return
      element.scrollTop = Math.max(0, read.top - PAGE_GUTTER)
      setScrollTop(element.scrollTop)
      setScrollLeft(element.scrollLeft)
      return
    }
    // 가운데 지점이 걸친 쪽. 여러 장이 한 줄이면 가로 자리까지 맞는 쪽, 없으면 그 줄(또는 그 아래)의 첫 쪽
    let index = previous.boxes.findIndex((box) => oldY >= box.top && oldY < box.top + box.height && oldX >= box.left && oldX < box.left + box.width)
    if (index < 0) index = previous.boxes.findIndex((box) => oldY < box.top + box.height)
    if (index < 0) index = previous.boxes.length - 1
    const before = previous.boxes[index]
    const after = boxes[index]
    if (before === undefined || after === undefined || before.height <= 0 || before.width <= 0) return
    const fractionY = Math.min(Math.max((oldY - before.top) / before.height, 0), 1)
    const fractionX = (oldX - before.left) / before.width
    const newY = after.top + fractionY * after.height
    const newX = contentLeft + after.left + fractionX * after.width
    element.scrollTop = Math.max(0, newY - anchor.y)
    element.scrollLeft = Math.max(0, newX - anchor.x)
    setScrollTop(element.scrollTop)
    setScrollLeft(element.scrollLeft)
  }, [boxes, contentWidth, marginFraction, measured.height, measured.width, rotation])
  const scrollableHeight = Math.max(docHeight - measured.height, 0)
  const scrollbarHeight =
    docHeight > 0 ? Math.max((measured.height / docHeight) * measured.height, 48) : measured.height
  const scrollbarTravel = Math.max(measured.height - scrollbarHeight - 16, 0)
  const scrollbarScrollTop = Math.min(Math.max(scrollTop, 0), scrollableHeight)
  const scrollbarTop =
    scrollableHeight > 0 ? 8 + (scrollbarScrollTop / scrollableHeight) * scrollbarTravel : 8

  // 막대를 누른 자리로 바로 간다(손잡이 가운데가 그 자리에 오게). 누른 채 끌면 그대로 따라온다.
  // 손잡이 위를 누르면 예전처럼 그 자리에서 잡아 끈다.
  const handleScrollbarPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    // 목차 제목 칸의 빈 곳은 막대가 아니다
    if ((event.target as Element).closest('.pdf-scrollbar-labels') !== null) return
    const element = scrollerRef.current
    const bar = event.currentTarget
    bar.setPointerCapture(event.pointerId)
    let startScrollTop = scrollTop
    const onThumb = (event.target as Element).closest('.pdf-scrollbar-thumb') !== null
    if (!onThumb && element !== null && scrollbarTravel > 0) {
      const y = event.clientY - bar.getBoundingClientRect().top - 8 - scrollbarHeight / 2
      startScrollTop = Math.min(Math.max((y / scrollbarTravel) * scrollableHeight, 0), scrollableHeight)
      element.scrollTop = startScrollTop
      setScrollTop(startScrollTop)
    }
    scrollDragRef.current = { pointerId: event.pointerId, startY: event.clientY, startScrollTop }
  }

  // 손 도구: 글자가 없는 곳을 잡고 끌면 화면을 옮긴다(글자 위는 SelectionLayer 가 먼저 받아 글을 고른다)
  const panRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const handlePanPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (interactionMode !== 'hand' || event.button !== 0 || event.nativeEvent.defaultPrevented) return
    if (event.target instanceof Element
      && event.target.closest('button, input, textarea, select, a, [contenteditable="true"], [role="button"], .selection-actions-anchor, .pdf-memo-card') !== null) return
    const element = event.currentTarget
    panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop, moved: false }
  }
  const handlePanPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (pan === null || pan.pointerId !== event.pointerId) return
    const dx = event.clientX - pan.x
    const dy = event.clientY - pan.y
    if (!pan.moved) {
      if (Math.hypot(dx, dy) < 3) return
      pan.moved = true
      if (typeof event.currentTarget.setPointerCapture === 'function') event.currentTarget.setPointerCapture(event.pointerId)
      document.body.classList.add('pdf-panning')
    }
    event.preventDefault()
    const element = event.currentTarget
    element.scrollLeft = pan.left - dx
    element.scrollTop = pan.top - dy
  }
  const finishPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (pan === null || pan.pointerId !== event.pointerId) return
    panRef.current = null
    document.body.classList.remove('pdf-panning')
    if (pan.moved && typeof event.currentTarget.hasPointerCapture === 'function' && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }
  useEffect(() => () => document.body.classList.remove('pdf-panning'), [])

  const flipAtRef = useRef(0)
  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && unit !== null) {
      // 넘겨 보기: 화면 끝에서 더 굴리면 다음(앞) 쪽으로. 한 번 굴림에 여러 장 넘어가지 않게 잠깐 쉰다
      const element = event.currentTarget
      const atBottom = element.scrollTop + element.clientHeight >= element.scrollHeight - 2
      const atTop = element.scrollTop <= 1
      const now = Date.now()
      if (now - flipAtRef.current < 350) return
      if (event.deltaY > 0 && atBottom && unit.last < pageSizes.length - 1) {
        flipAtRef.current = now
        goPaged(unit.last + 1, 'top')
      } else if (event.deltaY < 0 && atTop && unit.first > 0) {
        flipAtRef.current = now
        goPaged(unit.first - 1, 'bottom')
      }
      return
    }
    if (!event.ctrlKey || onZoomChange === undefined) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    zoomAnchorRef.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    const direction = event.deltaY < 0 ? 1 : -1
    onZoomChange(zoomScale > 0
      ? stepZoom(zoomPercent * zoomScale, direction) / zoomScale
      : stepZoom(zoomPercent, direction))
  }

  const handleScrollbarPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = scrollDragRef.current
    const element = scrollerRef.current
    if (drag === null || drag.pointerId !== event.pointerId || element === null || scrollbarTravel <= 0) return
    const next = Math.min(Math.max(drag.startScrollTop + ((event.clientY - drag.startY) / scrollbarTravel) * scrollableHeight, 0), scrollableHeight)
    element.scrollTop = next
    setScrollTop(next)
  }

  const finishScrollbarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scrollDragRef.current?.pointerId !== event.pointerId) return
    scrollDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  // 스크롤 막대 위의 목차 눈금(세 단계까지). 막대에 마우스를 올리면 왼쪽에 제목이 펼쳐지고, 눌러서 그 자리로 간다
  const [outlineMarks, setOutlineMarks] = useState<readonly PdfOutlineEntry[]>([])
  useEffect(() => {
    let alive = true
    setOutlineMarks([])
    void Promise.resolve()
      .then(() => pdfOutline(docId))
      .then((entries) => {
        if (alive) setOutlineMarks(entries.filter((entry) => entry.depth <= SCROLLBAR_OUTLINE_DEPTH && entry.page !== null))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [docId])
  const scrollbarMarks = useMemo(() => {
    if (paged || scrollableHeight <= 0 || scrollbarTravel <= 0) return []
    const seen = new Set<number>()
    return outlineMarks.flatMap((entry) => {
      const box = entry.page === null ? undefined : boxes[entry.page]
      if (box === undefined) return []
      const target = Math.min(box.top, scrollableHeight)
      const y = Math.round(8 + scrollbarHeight / 2 + (target / scrollableHeight) * scrollbarTravel)
      // 같은 자리에 겹치는 눈금은 하나만(앞의 것 = 더 큰 단계)
      if (seen.has(y) || seen.has(y - 1) || seen.has(y + 1)) return []
      seen.add(y)
      return [{ entry, y, target }]
    })
  }, [boxes, outlineMarks, paged, scrollableHeight, scrollbarHeight, scrollbarTravel])
  // 제목은 겹치지 않는 것만 보인다. 큰 단계(장)부터 자리를 잡고, 남는 틈에 작은 단계를 채운다
  const scrollbarLabels = useMemo(() => {
    const placed: { entry: PdfOutlineEntry; y: number; target: number; index: number }[] = []
    const order = scrollbarMarks
      .map((mark, index) => ({ ...mark, index }))
      .sort((left, right) => left.entry.depth - right.entry.depth || left.index - right.index)
    for (const mark of order) {
      if (placed.some((other) => Math.abs(other.y - mark.y) < SCROLLBAR_LABEL_GAP)) continue
      placed.push(mark)
    }
    return placed.sort((left, right) => left.y - right.y)
  }, [scrollbarMarks])
  // 지금 보는 쪽이 속한 목차(제목 칸에서 강조)
  const currentMarkIndex = (() => {
    let found = -1
    scrollbarMarks.forEach((mark, index) => {
      if ((mark.entry.page ?? 0) <= currentPage) found = index
    })
    return found
  })()
  const jumpTo = (target: number) => {
    const element = scrollerRef.current
    if (element === null) return
    element.scrollTop = target
    setScrollTop(target)
  }

  // ---------- 책갈피 핀 ----------
  // 막대 위 높이 ↔ 스크롤 위치(목차 눈금과 같은 셈). 핀은 그 자리를 화면 맨 위에 두는 스크롤 위치에 꽂힌다
  const trackTop = 8 + scrollbarHeight / 2
  const pinsShown = !paged && scrollableHeight > 0 && scrollbarTravel > 0
  const placedPins = useMemo<readonly PlacedPin[]>(() => {
    if (!pinsShown) return []
    return pins.flatMap((pin) => {
      const box = boxes[pin.page]
      if (box === undefined) return []
      const target = Math.min(Math.max(box.top + (pin.y ?? 0) * box.height - 6, 0), scrollableHeight)
      return [{ pin, target, y: Math.round(trackTop + (target / scrollableHeight) * scrollbarTravel) }]
    })
  }, [boxes, pins, pinsShown, scrollableHeight, scrollbarTravel, trackTop])
  const [editingPinId, setEditingPinId] = useState<string | null>(null)
  // 막대에 마우스를 올리면 그 높이에 흐린 새 핀이 따라온다
  const [ghostY, setGhostY] = useState<number | null>(null)
  const pinPress = useRef(createPinPressTracker())
  const trackGhost = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (onAddPin === undefined || !pinsShown || scrollDragRef.current !== null) return
    const rect = event.currentTarget.getBoundingClientRect()
    const y = Math.min(Math.max(event.clientY - rect.top, trackTop), trackTop + scrollbarTravel)
    setGhostY(Math.round(y))
  }
  /** 막대 위 높이(px) → 그 스크롤 자리에서 화면 맨 위에 오는 쪽과 쪽 안의 높이(0–1). 핀 꽂기·옮기기가 같이 쓴다 */
  const pinPlaceAt = (barY: number): { index: number; y: number } | null => {
    if (scrollbarTravel <= 0) return null
    const target = Math.min(Math.max(((barY - trackTop) / scrollbarTravel) * scrollableHeight, 0), scrollableHeight)
    const docY = target + 6
    let index = boxes.findIndex((box) => box.top + box.height > docY)
    if (index < 0) index = boxes.length - 1
    const box = boxes[index]
    if (box === undefined) return null
    return { index, y: Math.min(Math.max((docY - box.top) / Math.max(box.height, 1), 0), 1) }
  }
  const plantPin = () => {
    if (onAddPin === undefined || ghostY === null || scrollbarTravel <= 0) return
    const place = pinPlaceAt(ghostY)
    if (place === null) return
    const { index, y } = place
    // 기본 이름: 그 자리가 속한 목차 제목, 없으면 쪽 번호
    const section = [...outlineMarks].reverse().find((entry) => entry.page !== null && entry.page <= index)
    const id = onAddPin(index, y, section?.title ?? t('{page}쪽', { page: index + 1 }))
    setGhostY(null)
    setEditingPinId(id)
  }

  useEffect(() => {
    if (pageSizes.length > 0) onPageChange?.(currentPage + 1)
  }, [onPageChange, pageSizes.length, currentPage])

  const settledRange = useSettledPageRange(start, end)
  useEffect(() => {
    if (!hasText || renderWidth <= 0) return
    let alive = true

    for (let page = settledRange.start; page <= settledRange.end; page++) {
      void pageTextIndex(docId, page)
        .then((index) => {
          if (!alive) return
          setPageIndexes((previous) => {
            if (previous.has(page)) return previous
            const next = new Map(previous)
            next.set(page, index)
            return next
          })
        })
        .catch(() => {
          // 문서가 닫히는 순간의 진행 중 요청은 실패할 수 있다. 이미지 렌더와
          // 달리 선택 레이어는 보조 기능이므로 페이지 자체까지 가리지 않는다.
        })
    }

    return () => {
      alive = false
    }
  }, [docId, settledRange.end, hasText, renderWidth, settledRange.start])

  // 링크도 글자처럼 보이는 페이지만 읽는다. 스캔본에도 링크는 있을 수 있어서
  // hasText 와 상관없이 읽는다. 링크를 그릴 수 없는 상황이면 아예 묻지 않는다.
  const linksEnabled = onLinkNavigate !== undefined || onExternalLink !== undefined
  useEffect(() => {
    if (!linksEnabled || renderWidth <= 0) return
    let alive = true
    for (let page = settledRange.start; page <= settledRange.end; page++) {
      void pdfPageLinks(docId, page)
        .then((links) => {
          if (!alive || links.length === 0) return
          setPageLinks((previous) => {
            if (previous.has(page)) return previous
            const next = new Map(previous)
            next.set(page, links)
            return next
          })
        })
        .catch(() => {
          // 링크는 보조 기능이다. 못 읽으면 링크 없이 보여 준다.
        })
    }
    return () => {
      alive = false
    }
  }, [docId, settledRange.end, linksEnabled, renderWidth, settledRange.start])

  const handleAnchorCreated = (anchor: Anchor) => {
    setAnchors((previous) => {
      const next = new Map(previous)
      next.set(anchor.page, anchor)
      return next
    })
    onAnchorCreated?.(anchor)
  }

  const pages: JSX.Element[] = []
  // renderWidth 가 0 이면 아직 상자를 못 잰 것이다. 그 상태로 요청하면
  // 아무도 볼 수 없는 폭의 페이지를 문서 전체만큼 긁어 오게 된다.
  if (renderWidth > 0) {
    for (let page = start; page <= end; page++) {
      const box = boxes[page]
      // noUncheckedIndexedAccess: visibleRange 가 범위를 보장하지만
      // 타입 시스템은 모른다.
      if (box === undefined) continue
      const index = pageIndexes.get(page) ?? (hasText ? undefined : EMPTY_PAGE_TEXT_INDEX)
      const pageSize = pageSizes[page]
      // 돌아가기 전 페이지의 화면 크기. 그림·글자 상자·형광펜은 이 크기로 그리고,
      // 돌린 것은 바깥 칸이 맡는다.
      const innerWidth = quarterTurned ? box.height : box.width
      const innerHeight = quarterTurned ? box.width : box.height
      const renderScale = pageSize === undefined || pageSize[0] <= 0 ? 1 : innerWidth / pageSize[0]
      const rotated = rotation !== 0
      // 기기 픽셀 경계에 맞춰 놓는다 — 반 픽셀에 걸치면 그림이 다시 보간돼 흐려진다
      const snap = (value: number) => Math.round(value * ratio) / ratio
      const slotLeft = snap(contentLeft + box.left)
      const slotTop = snap(box.top)
      // 이 쪽에서 화면에 보이는 부분(쪽 기준). 안 보이면(앞뒤로 미리 그리는 쪽) null
      // 위아래로 화면 반 높이만큼 넓혀 잡는다 — 곧 들어올 쪽·줄의 타일을 미리 받아 흐린 밑그림이 비치지 않게
      const lookahead = measured.height / 2
      const visibleTop = Math.max(0, scrollTop - lookahead - slotTop)
      const visibleBottom = Math.min(innerHeight, scrollTop + measured.height + lookahead - slotTop)
      const visibleLeft = Math.max(0, scrollLeft - slotLeft)
      const visibleRight = Math.min(innerWidth, scrollLeft + measured.width - slotLeft)
      const visible = visibleBottom > visibleTop && visibleRight > visibleLeft
        ? { left: visibleLeft, top: visibleTop, right: visibleRight, bottom: visibleBottom }
        : null
      const content = (
        <>
          <PageImage
            docId={docId}
            page={page}
            cssWidth={innerWidth}
            cssHeight={innerHeight}
            pageSize={pageSize}
            devicePixelRatio={ratio}
            visible={visible}
            allowTiles={!rotated}
          />
          {index !== undefined ? (
            <SelectionLayer
              docId={docId}
              page={page}
              index={index}
              renderScale={renderScale}
              width={innerWidth}
              height={innerHeight}
              sourceTitle={title}
              pageSize={pageSize ?? [innerWidth, innerHeight]}
              mode={interactionMode}
              highlightColor={selectedHighlightColor}
              anchor={anchors.get(page) ?? (highlightAnchor?.page === page ? highlightAnchor : undefined)}
              persistentHighlights={persistentHighlightsByPage.get(page)}
              otherNote={otherNote}
              passiveHighlights={highlightsByPage.get(page)}
              searchHighlights={searchHighlightsByPage.get(page)}
              onSendToCanvas={onSendToCanvas}
              onCopyWithSource={onCopyWithSource}
              onSearchDocuments={onSearchDocuments}
              onTranslate={onTranslateSelection}
              onSendTranslationToCanvas={onSendTranslatedSelection}
              onAnchorCreated={handleAnchorCreated}
              onSelectionChange={(selection) => {
                if (selection !== null) {
                  startDraftMemo(selection)
                  return
                }
                setAnchors((previous) => {
                  if (!previous.has(page)) return previous
                  const next = new Map(previous)
                  next.delete(page)
                  return next
                })
              }}
              onPersistentHighlightCreated={onPersistentHighlightCreated === undefined ? undefined : reportCreated}
              onPersistentHighlightRemoved={onPersistentHighlightRemoved}
              eraseHighlights={eraseHighlights}
              flashHighlightId={flashHighlightId ?? localFlashId}
              resetKey={selectionResetKey}
              onRegionHighlightResize={onPersistentHighlightUpdated === undefined || rotated
                ? undefined
                : (id, nextAnchor) => {
                    // 아직 저장 전인 새 표·그림 메모는 그 초안을, 저장된 것은 형광펜을 고친다(id 는 그대로)
                    if (draftMemo !== null && draftMemo.id === id) setDraftMemo(updatePersistentPdfHighlight(draftMemo, { anchor: nextAnchor }))
                    else onPersistentHighlightUpdated(id, { anchor: nextAnchor })
                  }}
              onPersistentHighlightHover={noteApi === null ? undefined : (id) => reportMemoHover(id !== null && noteApi.notesOf(id).length > 0 ? id : null)}
              onPersistentHighlightActivate={onPersistentHighlightUpdated === undefined
                ? undefined
                : (id, point) => {
                    // 박스 메모의 형광펜을 누르면 그 박스를 고치기로 연다
                    if (persistentHighlights.find((item) => item.id === id)?.box !== undefined) {
                      setEditingBoxId(id)
                      return
                    }
                    // 노트에 든 메모면 노트의 그 카드를 보인다(같은 색 창에 노트가 안 보이면 옆에 연다). 그 밖의 형광펜은 작은 메뉴(색·지우기)
                    if (memoAvailable && noteApi !== null && noteApi.notesOf(id).length > 0) {
                      setDraftMemo(null)
                      revealMemo(id)
                      return
                    }
                    setOpenHighlight({ id, point })
                  }}
            />
          ) : null}
          {aiPointer !== null && aiPointer.page === page ? <AiPointerLayer pointer={aiPointer} renderScale={renderScale} /> : null}
          {(interactionMode === 'text' || interactionMode === 'hand') && linksEnabled && !rotated ? (
            <LinkLayer
              // file: 링크는 Vault 안 문서를 가리키는 것만 눌린다
              links={(pageLinks.get(page) ?? []).filter((link) => link.target.kind !== 'uri' || !/^file:/iu.test(link.target.uri) || vaultFileTarget(link.target.uri, vaultRoot) !== null)}
              renderScale={renderScale}
              onInternal={(target) => onLinkNavigate?.(target.page + 1)}
              onExternal={(uri) => onExternalLink?.(uri)}
            />
          ) : null}
        </>
      )
      if (marginFraction > 0 && !rotated) {
        // 확장된 종이: 쪽 좌우로 이어지는 옅은 여백(쪽이 끝나는 자리는 점선)
        const margins = marginsOf(page)
        if (margins.marginLeft > 0) pages.push(<div key={`margin-l-${page}`} className="pdf-margin-paper pdf-margin-paper-left" aria-hidden="true" style={{ top: `${slotTop}px`, left: `${slotLeft - margins.marginLeft}px`, width: `${margins.marginLeft}px`, height: `${box.height}px` }} />)
        if (margins.marginRight > 0) pages.push(<div key={`margin-r-${page}`} className="pdf-margin-paper pdf-margin-paper-right" aria-hidden="true" style={{ top: `${slotTop}px`, left: `${slotLeft + box.width}px`, width: `${margins.marginRight}px`, height: `${box.height}px` }} />)
      }
      pages.push(
        <div
          key={page}
          data-page={page}
          className={`pdf-page-slot${rotated ? ' pdf-page-rotated' : ''}`}
          style={{
            top: `${slotTop}px`,
            left: `${slotLeft}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
          }}
        >
          {rotated ? (
            <div
              className="pdf-page-rotator"
              style={{
                width: `${innerWidth}px`,
                height: `${innerHeight}px`,
                left: `${(box.width - innerWidth) / 2}px`,
                top: `${(box.height - innerHeight) / 2}px`,
                transform: `rotate(${rotation}deg)`,
              }}
            >
              {content}
            </div>
          ) : content}
        </div>,
      )
    }
  }

  return (
    <>
      <div
        className={`pdf-pane${interactionMode === 'hand' ? ' pdf-pane-hand' : ''}${invert ? ' pdf-pane-inverted' : ''}${!invert && tone !== 'none' ? ` pdf-pane-tone-${tone}` : ''}${paged ? ' pdf-pane-paged' : ''}`}
        
        data-pdf-pane={docId}
        ref={scrollerRef}
        onDragOver={(event) => { if (onOverlayAdd !== undefined && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault() }}
        onDrop={(event) => {
          // 브라우저·다른 창에서 끌어 온 그림(탐색기 파일은 앱이 따로 받는다)
          const files = imageFilesOf(event.dataTransfer)
          if (files.length === 0 || onOverlayAdd === undefined) return
          event.preventDefault()
          void insertImages(files, { clientX: event.clientX, clientY: event.clientY })
        }}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onPointerDown={handlePanPointerDown}
        onPointerMove={handlePanPointerMove}
        onPointerUp={finishPan}
        onPointerCancel={finishPan}
        onPointerDownCapture={(event) => {
          // 쪽 누르기는 preventDefault 라 밖의 입력 칸(쪽·배율·이름 바꾸기 …)이 초점을 놓지 않는다: 여기서 뺀다.
          // 오른쪽 단추는 그대로 두고, 노트·쪽의 메모 칸(contenteditable)은 건드리지 않는다
          const field = document.activeElement
          if (event.button === 0 && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
            && event.target instanceof Node && event.currentTarget.contains(event.target) && !event.currentTarget.contains(field)) field.blur()
          // 메모를 쓰던 중에 페이지를 누르면 쓰기를 끝낸다(글이 있으면 저장, 없으면 새 메모는 사라진다).
          // 페이지 쪽 누르기는 포커스를 옮기지 않아서 저절로는 끝나지 않는다
          if (draftMemo === null && editingBoxId === null && draftBox === null) return
          // 고른 글 위 작업 메뉴(복사·번역 …)를 누르는 것은 쓰기를 끝내는 게 아니다 — 끝내면 고른 것이 풀려 단추가 듣지 않는다
          if (event.target instanceof Element && event.target.closest('.pdf-memo-card, .pdf-box-card, .selection-actions-anchor') !== null) return
          const active = document.activeElement
          if (active instanceof HTMLElement && active.closest('.pdf-memo-card, .pdf-box-card') !== null) active.blur()
        }}
      >
        {/* 전체 높이를 가진 빈 상자. 스크롤 막대의 길이는 이것 하나가 정한다 */}
        <div
          className="pdf-spacer"
          style={{ height: `${docHeight}px`, width: `${spacerWidth}px` }}
        >
          {pages}
          {showAddPage && boxes[pageSizes.length - 1] !== undefined ? (
            <button
              type="button"
              className="pdf-add-page"
              disabled={addingPage}
              style={{
                top: `${contentHeight + ADD_PAGE_GAP}px`,
                left: `${contentLeft + boxes[pageSizes.length - 1]!.left}px`,
                width: `${boxes[pageSizes.length - 1]!.width}px`,
                height: `${ADD_PAGE_HEIGHT}px`,
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                setAddingPage(true)
                void onAddPage!().finally(() => setAddingPage(false))
              }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{t('쪽 추가')}</span>
            </button>
          ) : null}
          {rotation === 0 ? (() => {
            const boxMemos = [...shownHighlights.filter((item) => item.anchor.docId === docId && item.box !== undefined), ...(draftBox === null ? [] : [draftBox])]
            if (boxMemos.length === 0) return null
            return (
              <MemoFormatSlotContext.Provider value={boxFormatSlot}>
              <PdfBoxMemos
                memos={boxMemos}
                draftId={draftBox?.id ?? null}
                editingId={editingBoxId}
                pageSizes={pageSizes}
                layoutOf={(page) => {
                  const placedBox = boxes[page]
                  return placedBox === undefined ? undefined : { top: placedBox.top, left: contentLeft + placedBox.left, width: placedBox.width, ...marginsOf(page) }
                }}
                width={spacerWidth}
                height={docHeight}
                onEdit={setEditingBoxId}
                onSave={saveBoxMemo}
                onCancelDraft={() => { setDraftBox(null); setEditingBoxId(null) }}
                onChange={(id, patch) => {
                  if (draftBox !== null && id === draftBox.id) setDraftBox(updatePersistentPdfHighlight(draftBox, patch))
                  else onPersistentHighlightUpdated?.(id, patch)
                }}
                onDelete={(id) => onPersistentHighlightRemoved?.(id)}
                onSendToNote={memoAvailable ? (id) => {
                  // 박스를 거두면 보통 형광펜 메모가 된다 — 같은 색 창에 보이는 노트(없으면 옆에 연 노트)에 카드로 넣는다
                  onPersistentHighlightUpdated?.(id, { box: null })
                  setEditingBoxId(null)
                  showInNote(id)
                } : undefined}
              />
              </MemoFormatSlotContext.Provider>
            )
          })() : null}
          {rotation === 0 && (overlays.length > 0 || interactionMode === 'edit') && onOverlayAdd !== undefined && onOverlayUpdate !== undefined && onOverlayRemove !== undefined ? (
            <PdfOverlayLayer
              overlays={overlays}
              pageSizes={pageSizes}
              layoutOf={(page) => {
                const placedBox = boxes[page]
                return placedBox === undefined ? undefined : { top: placedBox.top, left: contentLeft + placedBox.left, width: placedBox.width, ...marginsOf(page) }
              }}
              width={spacerWidth}
              height={docHeight}
              editMode={interactionMode === 'edit'}
              marginWriting={marginFraction > 0}
              tool={overlayTool}
              style={overlayStyle}
              onAdd={onOverlayAdd}
              onUpdate={onOverlayUpdate}
              onRemove={onOverlayRemove}
              // 지우개는 형광펜(메모)과 박스 메모도 지운다: 지나간 자리가 그 네모 안이면
              onErasePoint={onPersistentHighlightRemoved === undefined ? undefined : (page, point, erased) => {
                const near = (rect: { x: number; y: number; w: number; h: number }) => point.x >= rect.x - 2 && point.x <= rect.x + rect.w + 2 && point.y >= rect.y - 2 && point.y <= rect.y + rect.h + 2
                for (const highlight of shownHighlights) {
                  // 이 목록은 모든 문서의 형광펜이다: 지우는 문서의 것만 본다
                  if (highlight.anchor.docId !== docId || highlight.anchor.page !== page || erased.has(highlight.id)) continue
                  // 「다른 노트의 형광펜: 숨기기」로 감춘 것은 지우지 못한다(SelectionLayer 와 같은 조건)
                  if (otherNote?.mode === 'hide' && otherNote.labels.has(highlight.id) && !isFreshHighlight(highlight.id) && highlight.id !== flashHighlightId) continue
                  const box = highlight.box
                  const hit = highlight.anchor.rects.some(near) || (box !== undefined && near({ x: box.x, y: box.y, w: box.w, h: box.h ?? 48 }))
                  if (hit) {
                    erased.add(highlight.id)
                    onPersistentHighlightRemoved(highlight.id)
                  }
                }
              }}
              selectedId={overlaySelectedId}
              onSelect={setOverlaySelectedId}
              loadImage={loadImage}
              sampling={formatSampling && primary}
              onSamplePick={(pick) => {
                setFormatSampling(false)
                void applySamplePick(pick, {
                  pdf: { docId, pageSizes },
                  selected: overlays.find((item) => item.id === overlaySelectedId) ?? null,
                  onUpdateSelected: (patch) => { if (overlaySelectedId !== null) onOverlayUpdate?.(overlaySelectedId, patch) },
                  patchToolStyle: (patch) => patchToolStyle('text', patch),
                })
              }}
            />
          ) : null}
        </div>
      </div>
      {interactionMode === 'edit' && rotation === 0 && (primary || overlaySelectedId !== null) ? (
        <PdfOverlayPalette
          tool={overlayTool}
          style={overlayStyle}
          onToolChange={(next) => { setOverlayTool(next); setOverlaySelectedId(null) }}
          onStyleChange={patchOverlayStyle}
          selected={overlays.find((item) => item.id === overlaySelectedId) ?? null}
          onUpdateSelected={(patch) => { if (overlaySelectedId !== null) onOverlayUpdate?.(overlaySelectedId, patch) }}
          onRemoveSelected={() => {
            if (overlaySelectedId === null) return
            onOverlayRemove?.(overlaySelectedId)
            setOverlaySelectedId(null)
          }}
          onDone={() => onInteractionModeChange?.('text')}
        />
      ) : null}
      {primary && interactionMode === 'highlight' && rotation === 0 ? (
        <HighlighterStrip onDone={() => onInteractionModeChange?.('text')} />
      ) : null}
      {/* 박스 메모를 쓰는 동안의 서식 줄 자리: 박스 모드는 만지는 첫 보기(primary)만이지만, 쓰는 박스가 있는 보기는 나눈 보기여도 이 자리가 있어야 서식 줄이 뜬다 */}
      {((primary && interactionMode === 'box') || editingBoxId !== null || draftBox !== null) && rotation === 0 ? (
        <PdfFloatPalette
          label={t('박스 메모')}
          icon={<BoxMemoIcon size={18} />}
          hint={editingBoxId === null && draftBox === null ? t('끌어서 박스 만들기') : undefined}
          onDone={() => {
            // 쓰던 박스가 있으면 저장하고 모드를 끝낸다
            const active = document.activeElement
            if (active instanceof HTMLElement && active.closest('.pdf-box-card') !== null) active.blur()
            onInteractionModeChange?.('text')
          }}
        >
          <div className="pdf-box-format-slot" ref={setBoxFormatSlot} />
        </PdfFloatPalette>
      ) : null}
      {scrollableHeight > 0 && (
        <div className="pdf-scrollbar" aria-hidden="true" onWheel={(event) => { if (!event.ctrlKey && scrollerRef.current !== null) scrollerRef.current.scrollTop += event.deltaY }} onPointerDown={handleScrollbarPointerDown} onPointerMove={(event) => { handleScrollbarPointerMove(event); trackGhost(event) }} onPointerLeave={() => setGhostY(null)} onPointerUp={finishScrollbarDrag} onPointerCancel={finishScrollbarDrag}>
          {ghostY !== null && onAddPin !== undefined ? (
            <button
              type="button"
              tabIndex={-1}
              className="pdf-pin-ghost"
              style={{ top: `${ghostY}px` }}
              title={t('두 번 눌러 책갈피 핀 꽂기')}
              aria-label={t('여기에 책갈피 핀 꽂기')}
              onPointerDown={(event) => {
                // 두 번 눌러야 꽂는다(한 번은 막대 옆 빈 자리를 누르려던 손일 수 있다). 누르는 순간 센다:
                // 떼기 전에 페이지 쪽이 포인터를 가져가면 click 이 오지 않는다
                event.stopPropagation()
                if (event.button !== 0) return
                event.preventDefault()
                if (pinPress.current.press(performance.now())) plantPin()
              }}
            >
              <PinHead />
            </button>
          ) : null}
          {scrollbarMarks.map(({ entry, y, target }) => (
            <i
              key={`${entry.page}:${entry.title}`}
              className={`pdf-scrollbar-mark pdf-scrollbar-mark-${entry.depth}`}
              style={{ top: `${y}px` }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                event.stopPropagation()
                jumpTo(target)
              }}
            />
          ))}
          {scrollbarLabels.length > 0 && (
            <div className="pdf-scrollbar-labels">
              {scrollbarLabels.map(({ entry, y, target, index }) => (
                <button
                  key={`${entry.page}:${entry.title}`}
                  type="button"
                  tabIndex={-1}
                  className={[
                    'pdf-scrollbar-label',
                    `pdf-scrollbar-label-${entry.depth}`,
                    index === currentMarkIndex ? 'pdf-scrollbar-label-current' : '',
                  ].filter(Boolean).join(' ')}
                  style={{ top: `${y}px` }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    event.stopPropagation()
                    jumpTo(target)
                  }}
                >
                  <span className="pdf-scrollbar-label-title">{entry.title}</span>
                  <span className="pdf-scrollbar-label-page">{(entry.page ?? 0) + 1}</span>
                </button>
              ))}
            </div>
          )}
          <span className="pdf-scrollbar-thumb" style={{ height: `${scrollbarHeight}px`, transform: `translateY(${scrollbarTop}px)` }} />
        </div>
      )}
      {scrollableHeight > 0 && (
        <PdfPins
          pins={placedPins}
          editingId={editingPinId}
          onEdit={setEditingPinId}
          onJump={jumpTo}
          onUpdate={onUpdatePin}
          track={{ top: trackTop, bottom: trackTop + scrollbarTravel }}
          onMove={onMovePin === undefined ? undefined : (id, barY) => {
            const place = pinPlaceAt(barY)
            if (place !== null) onMovePin(id, place.index, place.y)
          }}
          onRemove={onRemovePin}
        />
      )}
      {/* 스캔본 표시. 화면 구석에 조용히 둔다 — 사용자가 고칠 수 있는 일이
          아니라 경고할 것이 아니고, M5 에서 텍스트 발췌 메뉴가 잠길 때
          "왜 잠겼는지"를 미리 알려 두는 몫이다. */}
      {hasText || blank ? null : <ScanBadge docId={docId} />}
      {(() => {
        if (openHighlight === null || onPersistentHighlightUpdated === undefined) return null
        const highlight = persistentHighlights.find(({ id }) => id === openHighlight.id)
        if (highlight === undefined) return null
        const index = pageIndexes.get(highlight.anchor.page)
        const pageSize = pageSizes[highlight.anchor.page]
        return (
          <HighlightPopover
            highlight={highlight}
            point={openHighlight.point}
            onUpdate={onPersistentHighlightUpdated}
            onDelete={(id) => {
              onPersistentHighlightRemoved?.(id)
              setOpenHighlight(null)
            }}
            onClose={() => setOpenHighlight(null)}
            onSendToCanvas={onSendToCanvas === undefined || index === undefined || pageSize === undefined
              ? undefined
              : (target) => {
                  onSendToCanvas(createTextExcerptSelection(target.anchor, index, pageSize))
                  setOpenHighlight(null)
                }}
          />
        )
      })()}
    </>
  )
}
