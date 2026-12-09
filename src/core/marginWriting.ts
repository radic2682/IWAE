/**
 * 여백 필기: 쪽(또는 Markdown 종이) 좌우 바깥에도 쓰고 그리는 보기 설정.
 * 덮개 좌표는 그대로 쪽 좌표이고, 여백은 x < 0 또는 x > 쪽 폭인 자리일 뿐이다 — 저장 형식은 바뀌지 않는다.
 * 여백은 앱 안에서만 보이므로 내보내기·인쇄에서는 쪽 밖을 잘라 낸다(clipOverlaysToPage).
 */

import type { PdfInk, PdfLine, PdfOverlay } from './pdfOverlays'

/** 한쪽 여백 폭: 쪽 폭의 비율(PDF 쪽·Markdown 본문 단 모두 같다) */
export const MARGIN_FRACTION = 0.5

/** 여백이 켜져 있으면 MARGIN_FRACTION, 아니면 0 */
export function marginFractionOf(on: boolean): number {
  return on ? MARGIN_FRACTION : 0
}

/**
 * 한 줄 폭(rowWidth)에 쪽 `columns` 장을 놓고 줄의 맨 왼쪽·맨 오른쪽에 여백을 둘 때 쪽 한 장의 폭.
 * 여백이 0이면 layoutSpread 와 같은 값이다.
 */
export function pageWidthInRow(rowWidth: number, gap: number, columns: number, fraction: number): number {
  const cols = Number.isFinite(columns) && columns >= 1 ? Math.trunc(columns) : 1
  const f = Number.isFinite(fraction) && fraction > 0 ? fraction : 0
  const gapPx = Number.isFinite(gap) && gap > 0 ? gap : 0
  const width = Number.isFinite(rowWidth) && rowWidth > 0 ? rowWidth : 0
  return Math.max((width - gapPx * (cols - 1)) / (cols + 2 * f), 0)
}

/** 저장된 덮개 좌표가 이보다 멀리 벗어나면 안전한 범위로 붙인다(points) */
export const OVERLAY_COORD_LIMIT = 20000
export function clampOverlayCoord(value: number): number {
  return Math.min(Math.max(value, -OVERLAY_COORD_LIMIT), OVERLAY_COORD_LIMIT)
}

type Pt = readonly [number, number]

/** Liang–Barsky: 선분 a→b 를 [0,w]×[0,h] 로 자른다. 닿지 않으면 null */
export function clipSegmentToBox(a: Pt, b: Pt, w: number, h: number): { readonly a: Pt; readonly b: Pt; readonly startMoved: boolean; readonly endMoved: boolean } | null {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  let t0 = 0
  let t1 = 1
  const edges: readonly (readonly [number, number])[] = [[-dx, a[0]], [dx, w - a[0]], [-dy, a[1]], [dy, h - a[1]]]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return { a: [a[0] + t0 * dx, a[1] + t0 * dy], b: [a[0] + t1 * dx, a[1] + t1 * dy], startMoved: t0 > 0, endMoved: t1 < 1 }
}

const inside = (p: Pt, w: number, h: number) => p[0] >= 0 && p[0] <= w && p[1] >= 0 && p[1] <= h

function clipInk(ink: PdfInk, w: number, h: number): PdfInk[] {
  const runs: [number, number][][] = []
  let run: [number, number][] = []
  const flush = () => { if (run.length > 0) runs.push(run); run = [] }
  if (ink.points.length === 1) return inside(ink.points[0]!, w, h) ? [ink] : []
  for (let i = 1; i < ink.points.length; i++) {
    const clipped = clipSegmentToBox(ink.points[i - 1]!, ink.points[i]!, w, h)
    if (clipped === null) { flush(); continue }
    if (run.length === 0 || clipped.startMoved) {
      flush()
      run.push([clipped.a[0], clipped.a[1]])
    }
    run.push([clipped.b[0], clipped.b[1]])
    if (clipped.endMoved) flush()
  }
  flush()
  return runs.map((points, index) => ({ ...ink, id: index === 0 ? ink.id : `${ink.id}#${index}`, points }))
}

function clipLine(line: PdfLine, w: number, h: number): PdfLine[] {
  const clipped = clipSegmentToBox([line.x1, line.y1], [line.x2, line.y2], w, h)
  if (clipped === null) return []
  const { arrow: _arrow, arrowStart: _arrowStart, ...rest } = line
  return [{
    ...rest,
    x1: clipped.a[0], y1: clipped.a[1], x2: clipped.b[0], y2: clipped.b[1],
    // 잘린 끝에는 화살촉을 달지 않는다(쪽 밖에 있는 촉이다)
    ...(line.arrow === true && !clipped.endMoved ? { arrow: true } : {}),
    ...(line.arrowStart === true && !clipped.startMoved ? { arrowStart: true } : {}),
  }]
}

/**
 * 한 쪽(w×h points)에 찍히거나 구워질 덮개만 남긴다. 쪽 밖은 옮기지도 누르지도 않고 그냥 자른다:
 * 펜·선은 쪽 가장자리에서 기하로 자르고, 상자·그림·글 상자는 쪽에 닿지 않으면 뺀다(걸친 것은 쪽 경계가 자른다).
 */
export function clipOverlayToPage(overlay: PdfOverlay, size: readonly [number, number]): PdfOverlay[] {
  const [w, h] = size
  switch (overlay.kind) {
    case 'ink': return clipInk(overlay, w, h)
    case 'line': return clipLine(overlay, w, h)
    case 'text': {
      // 글 상자 높이는 글에 따라 자라므로 한 줄 높이만 확실한 것으로 본다
      const minHeight = overlay.size * 1.3
      return overlay.x >= w || overlay.x + overlay.w <= 0 || overlay.y >= h || overlay.y + minHeight <= 0 ? [] : [overlay]
    }
    case 'shape':
    case 'image':
      return overlay.x >= w || overlay.x + overlay.w <= 0 || overlay.y >= h || overlay.y + overlay.h <= 0 ? [] : [overlay]
  }
}

export function clipOverlaysToPages(overlays: readonly PdfOverlay[], pageSizes: readonly (readonly [number, number])[]): PdfOverlay[] {
  return overlays.flatMap((overlay) => {
    const size = pageSizes[overlay.page]
    // 쪽 크기를 모르면 자르지 않는다
    return size === undefined || !(size[0] > 0) || !(size[1] > 0) ? [overlay] : clipOverlayToPage(overlay, size)
  })
}
