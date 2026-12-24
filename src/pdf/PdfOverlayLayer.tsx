import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  createInk,
  createLine,
  createShape,
  createTextBox,
  dashArray,
  dashOf,
  dashPatch,
  inkPath,
  isMeaningfulLine,
  shapeBox,
  snapLineEnd,
  textFillColor,
  SHAPE_MIN_SIZE,
  TEXT_BOX_MIN_WIDTH,
  type OverlayPatch,
  type PdfImageBox,
  type PdfInk,
  type PdfLine,
  type PdfOverlay,
  type PdfShape,
  type PdfTextBox,
} from '../core/pdfOverlays'
import { naturalImageBox, resizeImageBox, type Size } from '../core/pdfImages'
import { overlayFontCss } from '../core/overlayFonts'
import type { BoxPageLayout } from './PdfBoxMemos'
import type { ToolStyle } from './overlayToolStore'
import { TextB, Trash, PaintBucket, BoundingBox, ArrowRight, ArrowsHorizontal, CornersOut } from '@phosphor-icons/react'
import '../ui/pdf-overlay.css'
import { t } from '../i18n'
import { imeKey } from '../ui/ime'
import { modalDialogOpen } from '../ui/modalOpen'

/** 서식 가져오기 중 눌린 곳: 글 상자, 아니면 쪽 위의 한 점(쪽 좌표) */
export type SamplePick =
  | { readonly kind: 'box'; readonly box: PdfTextBox }
  | { readonly kind: 'page'; readonly page: number; readonly point: { readonly x: number; readonly y: number } }

export type OverlayTool = 'text' | 'pen' | 'eraser' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'redact'

/** 새로 만들 것의 서식(도구마다 따로 기억한다: overlayToolStore) */
export type OverlayStyle = ToolStyle

/** 도형 도구인가 */
function shapeOfTool(tool: OverlayTool): PdfShape['shape'] | null {
  return tool === 'rect' ? 'rect' : tool === 'ellipse' ? 'ellipse' : tool === 'redact' ? 'redact' : null
}

interface PdfOverlayLayerProps {
  readonly overlays: readonly PdfOverlay[]
  readonly pageSizes: readonly (readonly [number, number])[]
  readonly layoutOf: (page: number) => BoxPageLayout | undefined
  readonly width: number
  readonly height: number
  /** 편집 모드: 새로 만들고 고르고 옮길 수 있다. 아니면 보기만(아래 글 선택을 막지 않는다) */
  readonly editMode: boolean
  /** 여백 필기가 켜져 있나: 켜져 있으면 layoutOf 가 준 좌우 여백(marginLeft·marginRight)에도 새로 쓰고 그린다. 꺼져 있으면 쪽 밖에서는 시작하지 못하지만, 이미 있는 것은 어디서나 누르고 옮긴다 */
  readonly marginWriting?: boolean
  readonly tool: OverlayTool
  readonly style: OverlayStyle
  readonly onAdd: (overlay: PdfOverlay) => void
  readonly onUpdate: (id: string, patch: OverlayPatch) => void
  readonly onRemove: (id: string) => void
  /** 지우개가 지나간 쪽 좌표: 형광펜·박스 메모도 지우게(바깥에서 맞춰 본다) */
  readonly onErasePoint?: (page: number, point: { readonly x: number; readonly y: number }, erased: Set<string>) => void
  /** 고른 덮개(서식은 위 떠 있는 도구창에서 바꾼다). 주면 고르기를 밖에서 쥔다 */
  readonly selectedId?: string | null
  readonly onSelect?: (id: string | null) => void
  /** 서식 가져오기(스포이트) 중인가: 켜져 있으면 누른 곳을 onSamplePick 에 넘기고 다른 동작은 하지 않는다 */
  readonly sampling?: boolean
  readonly onSamplePick?: (pick: SamplePick) => void
  /** 그림 상자의 그림 파일(Vault 기준 경로) → 화면에 보일 주소. 없으면 그림 상자는 빈 틀로 보인다 */
  readonly loadImage?: (src: string) => Promise<string | null>
}

type Point = { x: number; y: number }


/** 화살촉 두 변의 끝점(쪽 좌표). start 면 시작점 쪽 화살촉 */
function arrowHead(line: PdfLine, start = false): [Point, Point] {
  const tip = start ? { x: line.x1, y: line.y1 } : { x: line.x2, y: line.y2 }
  const angle = start ? Math.atan2(line.y1 - line.y2, line.x1 - line.x2) : Math.atan2(line.y2 - line.y1, line.x2 - line.x1)
  const size = Math.max(6, line.width * 4)
  const spread = Math.PI / 7
  return [
    { x: tip.x - Math.cos(angle - spread) * size, y: tip.y - Math.sin(angle - spread) * size },
    { x: tip.x - Math.cos(angle + spread) * size, y: tip.y - Math.sin(angle + spread) * size },
  ]
}

/**
 * PDF 위에 직접 쓰는 글 상자와 선(덮개 층). 편집 모드에서 글 상자 도구는 누른 자리에, 선·화살표 도구는 끌어서 그린다(Shift 면 수평·수직·45°).
 * 만든 것은 눌러 고르고 끌어 옮기며, 고르면 위에 속성 막대(색·크기·굵기·화살표·지우기)가 뜬다. Delete 로도 지운다.
 */
export function PdfOverlayLayer({ overlays, pageSizes, layoutOf, width, height, editMode, marginWriting = false, tool, style, onAdd, onUpdate, onRemove, onErasePoint, selectedId: controlledSelected, onSelect, sampling = false, onSamplePick, loadImage }: PdfOverlayLayerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  // 그림 상자 그림의 원래 픽셀 크기(「원래 크기」 단추가 쓴다). 그림을 읽을 때 채운다
  const naturalSizes = useRef(new Map<string, Size>())
  // 크기를 처음 알게 되면 다시 그려 「원래 크기」 단추를 켠다(ref 만 바꾸면 단추가 꺼진 채 남는다)
  const [, bumpNatural] = useState(0)
  const [ownSelected, setOwnSelected] = useState<string | null>(null)
  const selectedId = controlledSelected === undefined ? ownSelected : controlledSelected
  const setSelectedId = (id: string | null) => {
    if (controlledSelected === undefined) setOwnSelected(id)
    onSelect?.(id)
  }
  const [editingId, setEditingId] = useState<string | null>(null)
  // 끄는 중(놓을 때 한 번만 저장): 옮기는 덮개의 임시 값, 새로 그리는 선
  const [moving, setMoving] = useState<{ id: string; patch: OverlayPatch } | null>(null)
  const [drawing, setDrawing] = useState<{ page: number; from: Point; to: Point; square?: boolean; textBox?: boolean } | null>(null)
  // 펜으로 그리는 중인 획(쪽 좌표 점들)
  const [inking, setInking] = useState<{ page: number; points: [number, number][] } | null>(null)
  // 새 글 상자: 글을 쓰기 전에는 저장하지 않는다(빈 상자가 쌓이지 않게)
  const [draft, setDraft] = useState<PdfTextBox | null>(null)
  // 쓰는 중인 글 상자를 끝내는 함수(빈 곳을 누르면 새 상자를 만들지 않고 이것만 부른다)
  const commitEditingRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!editMode) {
      commitEditingRef.current?.()
      setSelectedId(null)
      setEditingId(null)
    }
  }, [editMode])

  // 지우기 키는 마지막으로 누르거나 초점을 둔 곳이 이 문서 칸일 때만 받는다(노트 칸 · 사이드바로 옮겨 갔으면 그쪽의 키다)
  const ownsKeysRef = useRef(true)
  useEffect(() => {
    const track = (event: Event) => {
      const root = rootRef.current
      const target = event.target
      if (root === null || !(target instanceof Element)) return
      // 서식 띠와 그 메뉴는 칸 밖(상단바 · body)에 그려져도 이 칸의 도구다
      if (target.closest('.doc-format-strip, [role="menu"], [role="listbox"]') !== null) return
      const home = root.closest('.pdf-split-cell') ?? root.closest('.pane-frame') ?? root
      ownsKeysRef.current = home.contains(target)
    }
    window.addEventListener('pointerdown', track, true)
    window.addEventListener('focusin', track, true)
    return () => {
      window.removeEventListener('pointerdown', track, true)
      window.removeEventListener('focusin', track, true)
    }
  }, [])

  // Delete·Backspace 로 고른 것을 지운다(글을 쓰는 중에는 글자를 지우는 것이므로 제외)
  useEffect(() => {
    if (!editMode || selectedId === null || editingId !== null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (event.defaultPrevented || !ownsKeysRef.current || modalDialogOpen()) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/iu.test(target.tagName))) return
      event.preventDefault()
      onRemove(selectedId)
      setSelectedId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editMode, editingId, onRemove, selectedId])

  /** 화면 점 → (쪽, 쪽 좌표). 쪽 밖이면 null */
  const pageAt = (clientX: number, clientY: number): { page: number; point: Point; scale: number } | null => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (rect === undefined) return null
    const x = clientX - rect.left
    const y = clientY - rect.top
    for (let page = 0; page < pageSizes.length; page++) {
      const layout = layoutOf(page)
      const size = pageSizes[page]
      if (layout === undefined || size === undefined || size[0] <= 0) continue
      const scale = layout.width / size[0]
      // 여백 필기: 쪽 좌우의 여백도 이 쪽에 속한다(쪽 좌표 x 가 음수이거나 쪽 폭보다 크다)
      const marginLeft = marginWriting ? layout.marginLeft ?? 0 : 0
      const marginRight = marginWriting ? layout.marginRight ?? 0 : 0
      if (x >= layout.left - marginLeft && x <= layout.left + layout.width + marginRight && y >= layout.top && y <= layout.top + size[1] * scale) {
        return { page, point: { x: (x - layout.left) / scale, y: (y - layout.top) / scale }, scale }
      }
    }
    return null
  }

  /** 새로 놓을 수 있는 가로 범위(쪽 좌표): 쪽 폭, 여백 필기가 켜져 있으면 좌우 여백까지 */
  const xRangeOf = (page: number): readonly [number, number] => {
    const size = pageSizes[page]
    if (size === undefined) return [0, 0]
    const layout = layoutOf(page)
    if (!marginWriting || layout === undefined || size[0] <= 0) return [0, size[0]]
    const scale = layout.width / size[0]
    return [-(layout.marginLeft ?? 0) / scale, size[0] + (layout.marginRight ?? 0) / scale]
  }
  /** 범위에 이미 있는 덮개의 자리를 더해 넓힌다(여백에 있던 것이 끌 때 쪽 안으로 튀지 않게) */
  const widenTo = (range: readonly [number, number], left: number, right: number): readonly [number, number] => [Math.min(range[0], left), Math.max(range[1], right)]

  const clampPoint = (point: Point, page: number): Point => {
    const size = pageSizes[page]
    if (size === undefined) return point
    const [lo, hi] = xRangeOf(page)
    return { x: Math.min(Math.max(point.x, lo), hi), y: Math.min(Math.max(point.y, 0), size[1]) }
  }

  // 지우개: 누른 채 지나가는 덮개(펜 획·선·글 상자)를 지운다
  // 끄는 동안의 이동 듣개는 누를 때의 eraseAt 을 쥐고 있다: 형광펜 지우기는 가장 새 함수를 부른다
  const onErasePointRef = useRef(onErasePoint)
  onErasePointRef.current = onErasePoint
  const eraseAt = (clientX: number, clientY: number, erased: Set<string>) => {
    if (onErasePointRef.current !== undefined) {
      const hit = pageAt(clientX, clientY)
      if (hit !== null) onErasePointRef.current(hit.page, hit.point, erased)
    }
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      if (!(element instanceof Element) || rootRef.current?.contains(element) !== true) continue
      const id = element.closest('[data-overlay-id]')?.getAttribute('data-overlay-id')
      if (id != null && !erased.has(id)) {
        erased.add(id)
        onRemove(id)
        if (selectedId === id) setSelectedId(null)
      }
    }
  }
  const handleEraserDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!editMode || tool !== 'eraser' || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const erased = new Set<string>()
    eraseAt(event.clientX, event.clientY, erased)
    const onMove = (moveEvent: PointerEvent) => eraseAt(moveEvent.clientX, moveEvent.clientY, erased)
    const finish = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  // 서식 가져오기: 글 상자를 누르면 그 상자, 아니면 쪽 위의 점을 넘긴다(다른 동작은 막는다)
  const handleSamplingDown = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    if (!editMode || !sampling || onSamplePick === undefined || event.button !== 0) return false
    if (event.target instanceof Element && event.target.closest('.pdf-overlay-mini') !== null) return false
    event.preventDefault()
    event.stopPropagation()
    commitEditingRef.current?.()
    const id = event.target instanceof Element ? event.target.closest('[data-overlay-id]')?.getAttribute('data-overlay-id') : null
    const box = id == null ? undefined : overlays.find((item): item is PdfTextBox => item.id === id && item.kind === 'text')
    if (box !== undefined) {
      onSamplePick({ kind: 'box', box })
      return true
    }
    const hit = pageAt(event.clientX, event.clientY)
    if (hit !== null) onSamplePick({ kind: 'page', page: hit.page, point: hit.point })
    return true
  }

  /** 새 글 상자의 서식(지금 글 상자 도구에 기억된 것) */
  const newTextInit = () => ({ color: style.color, size: style.textSize, ...(style.bold ? { bold: true } : {}), ...(style.textFill === 'none' ? {} : { fill: style.textFill }), ...(style.border ? { border: true, ...(style.textBorderColor === '' ? {} : { borderColor: style.textBorderColor }) } : {}), ...(style.textFont === '' ? {} : { font: style.textFont }) })

  // 쓰는 중인 새 상자에도 바꾼 서식을 입힌다(아직 overlays 에 없어 서식 띠가 직접 고치지 못한다)
  useEffect(() => {
    if (tool !== 'text') return
    setDraft((current) => {
      if (current === null) return null
      const { bold: _bold, fill: _fill, border: _border, borderColor: _borderColor, font: _font, ...base } = current
      return { ...base, ...newTextInit() }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 서식이 바뀔 때만
  }, [style])

  // 빈 곳을 누르면: 글 상자는 그 자리에 만들고, 선은 끌어서 그린다. 만든 것이 없는 자리면 고른 것을 푼다
  const handleSurfaceDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!editMode || event.button !== 0 || event.target !== event.currentTarget) return
    // 쓰는 중이거나 고른 것이 있으면, 빈 곳 누르기는 그것을 끝내기·풀기만 한다(바로 새 글 상자를 만들지 않는다)
    if (editingId !== null) {
      event.preventDefault()
      commitEditingRef.current?.()
      return
    }
    const hadSelection = selectedId !== null
    const hit = pageAt(event.clientX, event.clientY)
    setSelectedId(null)
    if (hit === null) return
    event.preventDefault()
    if (tool === 'text') {
      if (hadSelection) return
      // 누르면 기본 너비로 바로, 끌면 그 너비로 만든다
      const page = hit.page
      const from = hit.point
      const target = event.currentTarget
      target.setPointerCapture?.(event.pointerId)
      const textInit = newTextInit()
      setDrawing({ page, from, to: from, textBox: true })
      const onTextMove = (moveEvent: PointerEvent) => {
        const at = pageAt(moveEvent.clientX, moveEvent.clientY)
        setDrawing({ page, from, to: at === null || at.page !== page ? from : clampPoint(at.point, page), textBox: true })
      }
      const finishText = (upEvent: PointerEvent) => {
        window.removeEventListener('pointermove', onTextMove)
        window.removeEventListener('pointerup', finishText)
        window.removeEventListener('pointercancel', finishText)
        setDrawing(null)
        if (upEvent.type === 'pointercancel') return
        const at = pageAt(upEvent.clientX, upEvent.clientY)
        const to = at === null || at.page !== page ? from : clampPoint(at.point, page)
        const dragged = Math.abs(to.x - from.x) >= TEXT_BOX_MIN_WIDTH / 2
        const box = fitTextBox(createTextBox(page, Math.min(from.x, to.x), dragged ? Math.min(from.y, to.y) : from.y, { ...textInit, ...(dragged ? { w: Math.max(Math.abs(to.x - from.x), TEXT_BOX_MIN_WIDTH) } : {}) }))
        setDraft(box)
        setSelectedId(box.id)
        setEditingId(box.id)
      }
      window.addEventListener('pointermove', onTextMove)
      window.addEventListener('pointerup', finishText)
      window.addEventListener('pointercancel', finishText)
      return
    }
    const target = event.currentTarget
    target.setPointerCapture?.(event.pointerId)
    if (tool === 'pen') {
      const page = hit.page
      const points: [number, number][] = [[hit.point.x, hit.point.y]]
      setInking({ page, points: [...points] })
      const onInkMove = (moveEvent: PointerEvent) => {
        const rect = rootRef.current?.getBoundingClientRect()
        const layout = layoutOf(page)
        const size = pageSizes[page]
        if (rect === undefined || layout === undefined || size === undefined || size[0] <= 0) return
        const scale = layout.width / size[0]
        // 쪽 밖으로 나가도 쪽 가장자리에 붙여 이어 그린다
        const point = clampPoint({ x: (moveEvent.clientX - rect.left - layout.left) / scale, y: (moveEvent.clientY - rect.top - layout.top) / scale }, page)
        points.push([point.x, point.y])
        setInking({ page, points: [...points] })
      }
      const finishInk = (upEvent: PointerEvent) => {
        window.removeEventListener('pointermove', onInkMove)
        window.removeEventListener('pointerup', finishInk)
        window.removeEventListener('pointercancel', finishInk)
        setInking(null)
        if (upEvent.type === 'pointercancel') return
        // 한 번 콕 누른 것은 점으로 남긴다(획이 너무 짧아도)
        const ink = createInk(page, points, { color: style.color, width: style.lineWidth })
        onAdd(ink)
      }
      window.addEventListener('pointermove', onInkMove)
      window.addEventListener('pointerup', finishInk)
      window.addEventListener('pointercancel', finishInk)
      return
    }
    const from = hit.point
    const page = hit.page
    const shape = shapeOfTool(tool)
    setDrawing({ page, from, to: from })
    // 선: Shift 면 수평·수직·45°. 도형: Shift 면 정사각형·원
    const endOf = (raw: Point, shift: boolean) => (shape === null && shift ? snapLineEnd(from, raw) : raw)
    const onMove = (moveEvent: PointerEvent) => {
      const at = pageAt(moveEvent.clientX, moveEvent.clientY)
      const raw = at === null ? from : clampPoint(at.page === page ? at.point : from, page)
      setDrawing({ page, from, to: endOf(raw, moveEvent.shiftKey), square: shape !== null && moveEvent.shiftKey })
    }
    const finish = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      const at = pageAt(upEvent.clientX, upEvent.clientY)
      const raw = at === null || at.page !== page ? from : clampPoint(at.point, page)
      const to = endOf(raw, upEvent.shiftKey)
      setDrawing(null)
      if (upEvent.type === 'pointercancel') return
      if (shape !== null) {
        const box = shapeBox(from, to, upEvent.shiftKey)
        if (box.w < SHAPE_MIN_SIZE || box.h < SHAPE_MIN_SIZE) return
        const made = { ...createShape(page, shape, from, to, { color: style.color, width: style.lineWidth, fill: style.fill, ...dashPatch(style.dash) }), ...box }
        onAdd(made)
        setSelectedId(made.id)
        return
      }
      if (!isMeaningfulLine(from, to)) return
      const line = createLine(page, from, to, { color: style.color, width: style.lineWidth, arrow: style.arrowEnd, arrowStart: style.arrowStart, ...dashPatch(style.dash) })
      onAdd(line)
      setSelectedId(line.id)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  /** 덮개를 끌어 옮긴다(글 상자는 가장자리·머리, 선은 어디든). dx, dy 를 쪽 좌표로 바꿔 임시 값으로 보이다가 놓을 때 저장 */
  const startMove = (event: React.PointerEvent<HTMLElement>, overlay: PdfOverlay, scale: number, mode: 'move' | 'resize' | 'resize-left' | 'end1' | 'end2' | 'nw' | 'ne' | 'sw' | 'se' = 'move') => {
    if (!editMode || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    if (editingId !== null && editingId !== overlay.id) commitEditingRef.current?.()
    setSelectedId(overlay.id)
    const start = { x: event.clientX, y: event.clientY }
    const pageSize = pageSizes[overlay.page]
    const patchFor = (clientX: number, clientY: number, shift: boolean): OverlayPatch => {
      const dx = (clientX - start.x) / scale
      const dy = (clientY - start.y) / scale
      if (overlay.kind === 'text') {
        if (mode === 'resize') return { w: Math.max(overlay.w + dx, TEXT_BOX_MIN_WIDTH) }
        if (mode === 'resize-left') {
          const w = Math.max(overlay.w - dx, TEXT_BOX_MIN_WIDTH)
          return { x: overlay.x + overlay.w - w, w }
        }
        const [lo, hi] = widenTo(xRangeOf(overlay.page), overlay.x, overlay.x + 20)
        return pageSize === undefined ? { x: overlay.x + dx, y: overlay.y + dy } : { x: Math.min(Math.max(overlay.x + dx, lo), hi - 20), y: Math.min(Math.max(overlay.y + dy, 0), pageSize[1] - 10) }
      }
      if (overlay.kind === 'ink') {
        return { points: overlay.points.map(([x, y]) => [x + dx, y + dy] as const) }
      }
      if (overlay.kind === 'image') {
        // 네 모서리 손잡이: 맞은편 모서리를 붙든 채 비율을 지키며 크기를 바꾼다(Shift 면 자유롭게). 몸통: 옮기기(쪽 안에서만)
        if (mode === 'nw' || mode === 'ne' || mode === 'sw' || mode === 'se') {
          return pageSize === undefined ? {} : resizeImageBox(overlay, mode, dx, dy, !shift, { width: pageSize[0], height: pageSize[1] }, widenTo(xRangeOf(overlay.page), overlay.x, overlay.x + overlay.w))
        }
        const [lo, hi] = widenTo(xRangeOf(overlay.page), overlay.x, overlay.x + overlay.w)
        return pageSize === undefined ? { x: overlay.x + dx, y: overlay.y + dy } : { x: Math.min(Math.max(overlay.x + dx, lo), Math.max(hi - overlay.w, lo)), y: Math.min(Math.max(overlay.y + dy, 0), Math.max(pageSize[1] - overlay.h, 0)) }
      }
      if (overlay.kind === 'shape') {
        // 네 모서리 손잡이: 맞은편 모서리를 붙든 채 크기를 바꾼다(Shift 면 정사각형·원). 몸통: 옮기기
        if (mode === 'nw' || mode === 'ne' || mode === 'sw' || mode === 'se' || mode === 'resize') {
          const corner = mode === 'resize' ? 'se' : mode
          const left = corner === 'nw' || corner === 'sw'
          const top = corner === 'nw' || corner === 'ne'
          const fixed = { x: left ? overlay.x + overlay.w : overlay.x, y: top ? overlay.y + overlay.h : overlay.y }
          const moved = { x: (left ? overlay.x : overlay.x + overlay.w) + dx, y: (top ? overlay.y : overlay.y + overlay.h) + dy }
          const box = shapeBox(fixed, clampPoint(moved, overlay.page), shift)
          return { x: box.x, y: box.y, w: Math.max(box.w, SHAPE_MIN_SIZE), h: Math.max(box.h, SHAPE_MIN_SIZE) }
        }
        return { x: overlay.x + dx, y: overlay.y + dy }
      }
      if (mode === 'end1' || mode === 'end2') {
        const base = mode === 'end1' ? { x: overlay.x1 + dx, y: overlay.y1 + dy } : { x: overlay.x2 + dx, y: overlay.y2 + dy }
        const fixed = mode === 'end1' ? { x: overlay.x2, y: overlay.y2 } : { x: overlay.x1, y: overlay.y1 }
        const end = shift ? { ...fixed, ...snapLineEnd(fixed, base) } : base
        const clamped = clampPoint(end, overlay.page)
        return mode === 'end1' ? { x1: clamped.x, y1: clamped.y } : { x2: clamped.x, y2: clamped.y }
      }
      return { x1: overlay.x1 + dx, y1: overlay.y1 + dy, x2: overlay.x2 + dx, y2: overlay.y2 + dy }
    }
    let last: OverlayPatch | null = null
    const onMove = (moveEvent: PointerEvent) => {
      last = patchFor(moveEvent.clientX, moveEvent.clientY, moveEvent.shiftKey)
      setMoving({ id: overlay.id, patch: last })
    }
    const finish = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setMoving(null)
      if (last !== null) onUpdate(overlay.id, last)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const shown = [...overlays, ...(draft === null ? [] : [draft])].map((item) => moving?.id === item.id ? { ...item, ...moving.patch } as PdfOverlay : item)

  /** 새 글 상자가 쪽(여백 필기면 여백까지) 밖으로 나가지 않게 왼쪽으로 당기고, 그래도 넘치면 좁힌다 */
  const fitTextBox = (box: PdfTextBox): PdfTextBox => {
    const [lo, hi] = xRangeOf(box.page)
    const w = Math.min(box.w, hi - lo)
    return { ...box, w, x: Math.max(Math.min(box.x, hi - w), lo) }
  }

  /** 글 도구로 이미 고른 그림을 한 번 눌렀을 때: 그 자리에 새 글 상자를 만든다(그림 위에 글을 적을 수 있게) */
  const startTextAt = (page: number, point: Point) => {
    const box = fitTextBox(createTextBox(page, point.x, point.y, newTextInit()))
    setDraft(box)
    setSelectedId(box.id)
    setEditingId(box.id)
  }

  return (
    <div
      ref={rootRef}
      className={`pdf-overlay-layer${editMode ? ' pdf-overlay-layer-edit' : ''}${editMode && sampling ? ' pdf-overlay-layer-sampling' : ''}`}
      data-overlay-tool={editMode ? tool : undefined}
      style={{ width, height }}
      onPointerDown={handleSurfaceDown}
      onPointerDownCapture={(event) => { if (!handleSamplingDown(event)) handleEraserDown(event) }}
    >
      {shown.filter((item): item is PdfImageBox => item.kind === 'image').map((box) => {
        const layout = layoutOf(box.page)
        const size = pageSizes[box.page]
        if (layout === undefined || size === undefined || size[0] <= 0) return null
        const scale = layout.width / size[0]
        const selected = editMode && selectedId === box.id
        return (
          <div
            key={box.id}
            className={`pdf-overlay-image${selected ? ' pdf-overlay-image-selected' : ''}`}
            data-overlay-id={box.id}
            role="img"
            aria-label={box.alt === undefined || box.alt === '' ? t('그림 상자') : box.alt}
            style={{ left: layout.left + box.x * scale, top: layout.top + box.y * scale, width: box.w * scale, height: box.h * scale }}
            onPointerDown={(event) => {
              if (!editMode || tool === 'eraser') return
              const wasSelected = selectedId === box.id
              const at = pageAt(event.clientX, event.clientY)
              startMove(event, box, scale)
              // 글 도구로 이미 고른 그림을 끌지 않고 눌렀다 떼면 그 자리에 글 상자를 만든다
              if (tool === 'text' && wasSelected && at !== null) {
                const origin = { x: event.clientX, y: event.clientY }
                const onUp = (upEvent: PointerEvent) => {
                  window.removeEventListener('pointerup', onUp)
                  window.removeEventListener('pointercancel', onUp)
                  if (upEvent.type === 'pointerup' && Math.hypot(upEvent.clientX - origin.x, upEvent.clientY - origin.y) < 4) startTextAt(at.page, at.point)
                }
                window.addEventListener('pointerup', onUp)
                window.addEventListener('pointercancel', onUp)
              }
            }}
          >
            <PdfImageView src={box.src} loadImage={loadImage} onNatural={(natural) => {
              const known = naturalSizes.current.get(box.src)
              if (known?.w === natural.w && known.h === natural.h) return
              naturalSizes.current.set(box.src, natural)
              bumpNatural((count) => count + 1)
            }} />
            {selected ? (['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
              <span
                key={corner}
                className={`pdf-overlay-image-corner pdf-overlay-image-corner-${corner}`}
                role="separator"
                aria-label={t('그림 크기 조절')}
                onPointerDown={(event) => startMove(event, box, scale, corner)}
              />
            )) : null}
          </div>
        )
      })}

      <svg className="pdf-overlay-lines" width={width} height={height} aria-hidden="true">
        {shown.filter((item): item is PdfShape => item.kind === 'shape').map((shape) => {
          const layout = layoutOf(shape.page)
          const size = pageSizes[shape.page]
          if (layout === undefined || size === undefined || size[0] <= 0) return null
          const scale = layout.width / size[0]
          const box = { x: layout.left + shape.x * scale, y: layout.top + shape.y * scale, w: shape.w * scale, h: shape.h * scale }
          const strokeWidth = Math.max(shape.width * scale, 1)
          const redact = shape.shape === 'redact'
          // 가리기: 검게 덮고 빨간 점선 테두리(아직 정말 지운 것은 아니라는 표시)
          const look = redact ? {
            stroke: 'var(--annot-red)',
            strokeWidth: 1.5,
            fill: 'var(--redact-fill)',
            fillOpacity: 0.86,
            strokeDasharray: '5 3',
            strokeLinecap: undefined,
          } : {
            stroke: shape.color,
            strokeWidth,
            fill: shape.fill === true ? shape.color : 'none',
            fillOpacity: shape.fill === true ? 0.14 : undefined,
            strokeDasharray: dashArray(dashOf(shape), strokeWidth),
            strokeLinecap: dashOf(shape) === 'dot' ? 'round' as const : undefined,
          }
          const outline = (props: Record<string, unknown>) => shape.shape === 'ellipse'
            ? <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2} {...props} />
            : <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={2} {...props} />
          return (
            <g key={shape.id} className={`pdf-overlay-line pdf-overlay-shape${redact ? ' pdf-overlay-redact' : ''}${shape.fill === true ? ' pdf-overlay-shape-filled' : ''}${selectedId === shape.id ? ' pdf-overlay-line-selected' : ''}`}>
              {outline(look)}
              {editMode ? outline({
                className: 'pdf-overlay-line-hit pdf-overlay-shape-hit',
                fill: 'transparent',
                'data-overlay-id': shape.id,
                onPointerDown: (event: React.PointerEvent<SVGElement>) => startMove(event as unknown as React.PointerEvent<HTMLElement>, shape, scale),
              }) : null}
              {editMode && selectedId === shape.id ? ([
                ['nw', box.x, box.y], ['ne', box.x + box.w, box.y], ['sw', box.x, box.y + box.h], ['se', box.x + box.w, box.y + box.h],
              ] as const).map(([corner, cx, cy]) => (
                <rect key={corner} className={`pdf-overlay-handle pdf-overlay-corner pdf-overlay-corner-${corner}`} x={cx - 4.5} y={cy - 4.5} width={9} height={9} rx={2.5} onPointerDown={(event) => startMove(event as unknown as React.PointerEvent<HTMLElement>, shape, scale, corner)} />
              )) : null}
            </g>
          )
        })}
        {shown.filter((item): item is PdfLine => item.kind === 'line').map((line) => {
          const layout = layoutOf(line.page)
          const size = pageSizes[line.page]
          if (layout === undefined || size === undefined || size[0] <= 0) return null
          const scale = layout.width / size[0]
          const p = (x: number, y: number) => `${layout.left + x * scale},${layout.top + y * scale}`
          const [a, b] = arrowHead(line)
          const [sa, sb] = arrowHead(line, true)
          const sw = Math.max(line.width * scale, 1)
          return (
            <g key={line.id} className={`pdf-overlay-line${selectedId === line.id ? ' pdf-overlay-line-selected' : ''}`}>
              <line x1={layout.left + line.x1 * scale} y1={layout.top + line.y1 * scale} x2={layout.left + line.x2 * scale} y2={layout.top + line.y2 * scale} stroke={line.color} strokeWidth={sw} strokeLinecap="round" strokeDasharray={dashArray(dashOf(line), sw)} />
              {line.arrow === true ? <polyline points={`${p(a.x, a.y)} ${p(line.x2, line.y2)} ${p(b.x, b.y)}`} fill="none" stroke={line.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" /> : null}
              {line.arrowStart === true ? <polyline points={`${p(sa.x, sa.y)} ${p(line.x1, line.y1)} ${p(sb.x, sb.y)}`} fill="none" stroke={line.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" /> : null}
              {editMode ? (
                <line
                  className="pdf-overlay-line-hit"
                  x1={layout.left + line.x1 * scale} y1={layout.top + line.y1 * scale} x2={layout.left + line.x2 * scale} y2={layout.top + line.y2 * scale}
                  data-overlay-id={line.id}
                  onPointerDown={(event) => startMove(event as unknown as React.PointerEvent<HTMLElement>, line, scale)}
                />
              ) : null}
              {editMode && selectedId === line.id ? (
                <>
                  <circle className="pdf-overlay-handle" cx={layout.left + line.x1 * scale} cy={layout.top + line.y1 * scale} r={5} onPointerDown={(event) => startMove(event as unknown as React.PointerEvent<HTMLElement>, line, scale, 'end1')} />
                  <circle className="pdf-overlay-handle" cx={layout.left + line.x2 * scale} cy={layout.top + line.y2 * scale} r={5} onPointerDown={(event) => startMove(event as unknown as React.PointerEvent<HTMLElement>, line, scale, 'end2')} />
                </>
              ) : null}
            </g>
          )
        })}
        {shown.filter((item): item is PdfInk => item.kind === 'ink').map((ink) => {
          const layout = layoutOf(ink.page)
          const size = pageSizes[ink.page]
          if (layout === undefined || size === undefined || size[0] <= 0) return null
          const scale = layout.width / size[0]
          const d = inkPath(ink.points, (x, y) => [layout.left + x * scale, layout.top + y * scale])
          return (
            <g key={ink.id} className={`pdf-overlay-line pdf-overlay-ink${selectedId === ink.id ? ' pdf-overlay-line-selected' : ''}`}>
              <path d={d} fill="none" stroke={ink.color} strokeWidth={Math.max(ink.width * scale, 1)} strokeLinecap="round" strokeLinejoin="round" />
              {editMode ? (
                <path
                  className="pdf-overlay-line-hit"
                  d={d}
                  fill="none"
                  data-overlay-id={ink.id}
                  onPointerDown={(event) => startMove(event as unknown as React.PointerEvent<HTMLElement>, ink, scale)}
                />
              ) : null}
            </g>
          )
        })}
        {inking === null ? null : (() => {
          const layout = layoutOf(inking.page)
          const size = pageSizes[inking.page]
          if (layout === undefined || size === undefined || size[0] <= 0) return null
          const scale = layout.width / size[0]
          return (
            <path
              className="pdf-overlay-line-preview"
              d={inkPath(inking.points, (x, y) => [layout.left + x * scale, layout.top + y * scale])}
              fill="none"
              stroke={style.color}
              strokeWidth={Math.max(style.lineWidth * scale, 1)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )
        })()}
        {drawing === null ? null : (() => {
          const layout = layoutOf(drawing.page)
          const size = pageSizes[drawing.page]
          if (layout === undefined || size === undefined) return null
          const scale = layout.width / size[0]
          if (drawing.textBox === true) {
            const box = shapeBox(drawing.from, drawing.to)
            if (box.w < 4) return null
            return <rect className="pdf-overlay-text-preview" x={layout.left + box.x * scale} y={layout.top + box.y * scale} width={box.w * scale} height={Math.max(box.h * scale, style.textSize * scale * 1.6)} rx={2} />
          }
          const previewShape = shapeOfTool(tool)
          if (previewShape !== null) {
            const box = shapeBox(drawing.from, drawing.to, drawing.square === true)
            const psw = Math.max(style.lineWidth * scale, 1)
            const look = { stroke: style.color, strokeWidth: psw, fill: style.fill ? style.color : 'none', fillOpacity: style.fill ? 0.14 : undefined, strokeDasharray: dashArray(style.dash, psw), strokeLinecap: style.dash === 'dot' ? 'round' as const : undefined }
            return (
              <g className="pdf-overlay-line pdf-overlay-line-preview">
                {previewShape === 'ellipse'
                  ? <ellipse cx={layout.left + (box.x + box.w / 2) * scale} cy={layout.top + (box.y + box.h / 2) * scale} rx={box.w / 2 * scale} ry={box.h / 2 * scale} {...look} />
                  : <rect x={layout.left + box.x * scale} y={layout.top + box.y * scale} width={box.w * scale} height={box.h * scale} rx={2} {...look} />}
              </g>
            )
          }
          const withArrow = style.arrowEnd
          const preview = createLine(drawing.page, drawing.from, drawing.to, { color: style.color, width: style.lineWidth, arrow: withArrow, arrowStart: style.arrowStart })
          const [a, b] = arrowHead(preview)
          const [sa, sb] = arrowHead(preview, true)
          const lsw = Math.max(style.lineWidth * scale, 1)
          const p = (x: number, y: number) => `${layout.left + x * scale},${layout.top + y * scale}`
          return (
            <g className="pdf-overlay-line pdf-overlay-line-preview">
              <line x1={layout.left + drawing.from.x * scale} y1={layout.top + drawing.from.y * scale} x2={layout.left + drawing.to.x * scale} y2={layout.top + drawing.to.y * scale} stroke={style.color} strokeWidth={lsw} strokeLinecap="round" strokeDasharray={dashArray(style.dash, lsw)} />
              {style.arrowStart ? <polyline points={`${p(sa.x, sa.y)} ${p(drawing.from.x, drawing.from.y)} ${p(sb.x, sb.y)}`} fill="none" stroke={style.color} strokeWidth={lsw} strokeLinecap="round" strokeLinejoin="round" /> : null}
              {withArrow ? <polyline points={`${p(a.x, a.y)} ${p(drawing.to.x, drawing.to.y)} ${p(b.x, b.y)}`} fill="none" stroke={style.color} strokeWidth={Math.max(style.lineWidth * scale, 1)} strokeLinecap="round" strokeLinejoin="round" /> : null}
            </g>
          )
        })()}
      </svg>

      {shown.filter((item): item is PdfTextBox => item.kind === 'text').map((box) => {
        const layout = layoutOf(box.page)
        const size = pageSizes[box.page]
        if (layout === undefined || size === undefined || size[0] <= 0) return null
        const scale = layout.width / size[0]
        const editing = editingId === box.id
        return (
          <div
            key={box.id}
            className={`pdf-overlay-text${selectedId === box.id ? ' pdf-overlay-text-selected' : ''}${editing ? ' pdf-overlay-text-editing' : ''}${box.border === true ? ' pdf-overlay-text-border' : ''}`}
            data-overlay-id={box.id}
            style={{
              left: layout.left + box.x * scale,
              top: layout.top + box.y * scale,
              width: box.w * scale,
              fontSize: `${box.size * scale}px`,
              color: box.color,
              fontWeight: box.bold === true ? 700 : 400,
              background: box.fill === undefined ? 'transparent' : textFillColor(box.fill),
              ...(box.font === undefined ? {} : { fontFamily: overlayFontCss(box.font) }),
              ...(box.border === true && box.borderColor !== undefined ? { borderColor: box.borderColor } : {}),
            }}
            onPointerDown={(event) => {
              if (!editMode || editing) return
              startMove(event, box, scale)
            }}
            onDoubleClick={() => {
              if (!editMode) return
              if (editingId !== null && editingId !== box.id) commitEditingRef.current?.()
              setSelectedId(box.id)
              setEditingId(box.id)
            }}
          >
            {editing ? (
              <TextEditor
                initial={box.text}
                commitRef={commitEditingRef}
                onDone={(text) => {
                  setEditingId(null)
                  if (draft !== null && draft.id === box.id) {
                    setDraft(null)
                    if (text.trim() === '') setSelectedId(null)
                    else onAdd({ ...draft, text })
                    return
                  }
                  if (text.trim() === '') {
                    onRemove(box.id)
                    setSelectedId(null)
                  } else if (text !== box.text) onUpdate(box.id, { text })
                }}
              />
            ) : (
              <span className="pdf-overlay-text-body">{box.text}</span>
            )}
            {editMode && selectedId === box.id ? (
              <>
                <span
                  className="pdf-overlay-resize pdf-overlay-resize-left"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('글 상자 너비 조절(왼쪽)')}
                  onPointerDown={(event) => { event.stopPropagation(); if (editing) commitEditingRef.current?.(); startMove(event, box, scale, 'resize-left') }}
                />
                <span
                  className="pdf-overlay-resize"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('글 상자 너비 조절')}
                  onPointerDown={(event) => { event.stopPropagation(); if (editing) commitEditingRef.current?.(); startMove(event, box, scale, 'resize') }}
                />
              </>
            ) : null}
          </div>
        )
      })}

      {editMode && selectedId !== null && moving === null ? (() => {
        const item = shown.find((candidate) => candidate.id === selectedId)
        if (item === undefined || item.kind === 'ink') return null
        const layout = layoutOf(item.page)
        const size = pageSizes[item.page]
        if (layout === undefined || size === undefined || size[0] <= 0) return null
        const scale = layout.width / size[0]
        const left = layout.left + (item.kind === 'line' ? Math.min(item.x1, item.x2) : item.x) * scale
        const pageSize = size
        const top = layout.top + (item.kind === 'line' ? Math.min(item.y1, item.y2) : item.y) * scale
        const update = (patch: OverlayPatch) => onUpdate(item.id, patch)
        return (
          <div className="pdf-overlay-mini" role="toolbar" aria-label={t('고른 것 서식')} style={{ left, top: Math.max(top - 40, 2) }} onPointerDown={(event) => event.stopPropagation()}>
            {item.kind === 'text' ? (
              <>
                <button type="button" className={`pdf-overlay-mini-btn${item.bold === true ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('굵게')} aria-pressed={item.bold === true} title={t('굵게')} onClick={() => update({ bold: item.bold !== true })}><TextB size={14} weight="bold" /></button>
                <button type="button" className={`pdf-overlay-mini-btn${item.fill !== undefined ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('바탕')} title={t('바탕: 없음 → 흰색 → 노랑')} onClick={() => update({ fill: item.fill === undefined ? 'white' : item.fill === 'white' ? 'yellow' : undefined })}><span className="pdf-overlay-mini-swatch" style={{ background: item.fill === undefined ? 'transparent' : textFillColor(item.fill) }} /></button>
                <button type="button" className={`pdf-overlay-mini-btn${item.border === true ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('테두리')} aria-pressed={item.border === true} title={t('테두리')} onClick={() => update({ border: item.border !== true })}><BoundingBox size={14} /></button>
              </>
            ) : item.kind === 'image' ? (
              <>
                <button
                  type="button"
                  className="pdf-overlay-mini-btn"
                  aria-label={t('원래 크기')}
                  title={t('원래 크기')}
                  disabled={!naturalSizes.current.has(item.src)}
                  onClick={() => {
                    const natural = naturalSizes.current.get(item.src)
                    if (natural !== undefined) update(naturalImageBox(item, natural, { width: pageSize[0], height: pageSize[1] }, widenTo(xRangeOf(item.page), item.x, item.x + item.w)))
                  }}
                ><CornersOut size={14} /></button>
              </>
            ) : item.kind === 'shape' ? (
              <>
                <button type="button" className={`pdf-overlay-mini-btn${item.fill === true ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('안을 옅게 칠하기')} aria-pressed={item.fill === true} title={t('안을 옅게 칠하기')} onClick={() => update({ fill: item.fill !== true })}><PaintBucket size={14} /></button>
                <button type="button" className={`pdf-overlay-mini-btn${dashOf(item) !== 'solid' ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('점선')} title={t('선 모양: 실선 → 점선 → 짧은 점선')} onClick={() => update(dashPatch(dashOf(item) === 'solid' ? 'dash' : dashOf(item) === 'dash' ? 'dot' : 'solid'))}><span className={`pdf-overlay-mini-dash pdf-overlay-mini-dash-${dashOf(item)}`} /></button>
              </>
            ) : (
              <>
                <button type="button" className={`pdf-overlay-mini-btn${item.arrow === true ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('화살촉')} title={t('화살촉: 없음 → 끝 → 양쪽')} onClick={() => update(item.arrow !== true ? { arrow: true, arrowStart: undefined } : item.arrowStart !== true ? { arrowStart: true } : { arrow: undefined, arrowStart: undefined })}>{item.arrowStart === true ? <ArrowsHorizontal size={14} /> : <ArrowRight size={14} />}</button>
                <button type="button" className={`pdf-overlay-mini-btn${dashOf(item) !== 'solid' ? ' pdf-overlay-mini-on' : ''}`} aria-label={t('점선')} title={t('선 모양: 실선 → 점선 → 짧은 점선')} onClick={() => update(dashPatch(dashOf(item) === 'solid' ? 'dash' : dashOf(item) === 'dash' ? 'dot' : 'solid'))}><span className={`pdf-overlay-mini-dash pdf-overlay-mini-dash-${dashOf(item)}`} /></button>
              </>
            )}
            <span className="pdf-overlay-mini-sep" aria-hidden="true" />
            <button type="button" className="pdf-overlay-mini-btn" aria-label={t('고른 것 지우기')} title={t('지우기 (Delete)')} onClick={() => { onRemove(item.id); setSelectedId(null) }}><Trash size={14} /></button>
          </div>
        )
      })() : null}
    </div>
  )
}

/** 그림 상자 안의 그림. 파일을 읽어 오는 동안은 빈 틀이고, 못 읽으면 틀만 남는다 */
function PdfImageView({ src, loadImage, onNatural }: { readonly src: string; readonly loadImage?: (src: string) => Promise<string | null>; readonly onNatural: (size: Size) => void }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    setUrl(null)
    if (loadImage !== undefined) void loadImage(src).then((value) => { if (active) setUrl(value) }, () => undefined)
    return () => { active = false }
  }, [src, loadImage])
  if (url === null) return null
  return <img src={url} alt="" draggable={false} onLoad={(event) => { if (event.currentTarget.naturalWidth > 0) onNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight }) }} />
}

/** 글 상자 안 글쓰기(일반 글). 다른 곳을 누르거나 Esc 면 끝난다 */
function TextEditor({ initial, onDone, commitRef }: {
  readonly initial: string
  readonly onDone: (text: string) => void
  /** 밖에서 「여기까지 저장하고 끝내기」를 부를 수 있게 */
  readonly commitRef: React.MutableRefObject<(() => void) | null>
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const doneRef = useRef(false)
  const textRef = useRef(initial)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  useEffect(() => {
    const element = ref.current
    if (element === null) return
    element.innerText = initial
    element.focus()
    const range = document.createRange()
    range.selectNodeContents(element)
    range.collapse(false)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    // 처음 한 번만 채운다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const finish = () => {
    if (doneRef.current) return
    doneRef.current = true
    const text = ref.current?.isConnected === true ? ref.current.innerText : textRef.current
    onDoneRef.current(text.replace(/\n+$/u, ''))
  }
  // 밖에서 끝내기를 부를 수 있게 한다(빈 곳 누르기·다른 상자 고르기·모드 끄기는 포커스를 옮기지 않아 blur 가 오지 않는다)
  useLayoutEffect(() => {
    commitRef.current = () => finish()
    return () => { commitRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div
      ref={ref}
      className="pdf-overlay-editor"
      role="textbox"
      aria-multiline="true"
      aria-label={t('글 상자')}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onPointerDown={(event) => event.stopPropagation()}
      onInput={(event) => { textRef.current = event.currentTarget.innerText }}
      onBlur={() => finish()}
      onKeyDown={(event) => {
        event.stopPropagation()
        // 한글 조합 중의 Esc 는 입력기의 것(조합만 끝낸다)
        if (imeKey(event)) return
        if (event.key === 'Escape') {
          event.preventDefault()
          finish()
        }
      }}
    />
  )
}
