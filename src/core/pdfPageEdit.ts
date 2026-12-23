/**
 * PDF 쪽 편집(순서 바꾸기·돌리기·다른 PDF 쪽 끼워 넣기·빼기)의 계획과, 편집 뒤에 형광펜·책갈피·
 * 노트 출처를 새 쪽으로 옮기는 계산. 순수 함수만 둔다.
 *
 * 좌표는 PDFium 쪽 좌표(포인트, 원점 왼쪽 위, 이미 /Rotate 가 적용된 화면 방향)다. 쪽을 돌리면
 * 같은 글자의 좌표가 바뀌므로 그 쪽의 상자도 함께 돌린다.
 */
import type { Anchor, AnchorRect } from './anchor'

export type PageRotation = 0 | 90 | 180 | 270

/** 편집 화면의 쪽 하나 */
export interface PageEditItem {
  /** 화면 안에서만 쓰는 고유 키 */
  readonly key: string
  /** 없으면 편집 중인 문서. 있으면 끼워 넣을 다른 PDF 경로 */
  readonly source?: string
  /** 그 문서의 0-기반 쪽 */
  readonly page: number
  /** 지금보다 더 돌릴 각도 */
  readonly rotate: PageRotation
  /** 끼워 넣은 쪽의 출처 이름(화면 표시용) */
  readonly sourceTitle?: string
  /** 있으면 어느 문서의 쪽도 아닌 새 빈 쪽이다(크기는 PDF 포인트). source·page 는 쓰지 않는다 */
  readonly blank?: { readonly width: number; readonly height: number }
}

/** 저장 때 Rust 로 보내는 쪽 편집 계획의 한 줄 */
export function planOf(item: PageEditItem): { source?: string; page: number; rotate: PageRotation; blank?: { width: number; height: number } } {
  if (item.blank !== undefined) return { page: 0, rotate: item.rotate, blank: { width: item.blank.width, height: item.blank.height } }
  return { ...(item.source === undefined ? {} : { source: item.source }), page: item.page, rotate: item.rotate }
}

export function initialPageItems(pageCount: number): PageEditItem[] {
  return Array.from({ length: pageCount }, (_, page) => ({ key: `self:${page}`, page, rotate: 0 }))
}

export function rotateItem(item: PageEditItem, by: 90 | -90): PageEditItem {
  return { ...item, rotate: (((item.rotate + by) % 360 + 360) % 360) as PageRotation }
}

/** 0-기반 from 자리의 쪽들을 to 자리로 옮긴다(to 는 옮긴 뒤 기준이 아니라 지금 목록 기준) */
export function moveItems<T>(items: readonly T[], indexes: readonly number[], to: number): T[] {
  const picked = new Set(indexes)
  const moving = items.filter((_, index) => picked.has(index))
  const rest = items.filter((_, index) => !picked.has(index))
  const before = items.slice(0, to).filter((_, index) => !picked.has(index)).length
  return [...rest.slice(0, before), ...moving, ...rest.slice(before)]
}

export function isUnchanged(items: readonly PageEditItem[], pageCount: number): boolean {
  return items.length === pageCount
    && items.every((item, index) => item.blank === undefined && item.source === undefined && item.page === index && item.rotate === 0)
}

/** 원본 쪽 → 새 자리와 더 돌린 각도. 뺀 쪽은 없다(형광펜도 함께 빠진다) */
export interface PageMove {
  readonly to: number
  readonly rotate: PageRotation
}

export function pageMoves(items: readonly PageEditItem[]): Map<number, PageMove> {
  const moves = new Map<number, PageMove>()
  items.forEach((item, index) => {
    // 같은 원본 쪽이 두 번 들어가면(복제) 첫 자리를 따른다
    if (item.blank === undefined && item.source === undefined && !moves.has(item.page)) moves.set(item.page, { to: index, rotate: item.rotate })
  })
  return moves
}

/** 시계 방향으로 rotate 만큼 돌린 쪽에서의 상자. size 는 돌리기 전 쪽의 [폭, 높이] */
export function rotateRect(rect: AnchorRect, rotate: PageRotation, size: readonly [number, number]): AnchorRect {
  const [width, height] = size
  switch (rotate) {
    case 90: return { x: height - rect.y - rect.h, y: rect.x, w: rect.h, h: rect.w }
    case 180: return { x: width - rect.x - rect.w, y: height - rect.y - rect.h, w: rect.w, h: rect.h }
    case 270: return { x: rect.y, y: width - rect.x - rect.w, w: rect.h, h: rect.w }
    default: return rect
  }
}

/** 시계 방향으로 rotate 만큼 돌린 쪽에서의 점. size 는 돌리기 전 쪽의 [폭, 높이] */
export function rotatePoint(x: number, y: number, rotate: PageRotation, size: readonly [number, number]): [number, number] {
  const rect = rotateRect({ x, y, w: 0, h: 0 }, rotate, size)
  return [rect.x, rect.y]
}

/** 바로 선 채로 남는 상자(그림·글): 크기는 그대로 두고 가운데만 돌린 자리로 옮긴다 */
export function rotateUpright(x: number, y: number, w: number, h: number, rotate: PageRotation, size: readonly [number, number]): { x: number; y: number } {
  const [cx, cy] = rotatePoint(x + w / 2, y + h / 2, rotate, size)
  return { x: cx - w / 2, y: cy - h / 2 }
}

/** 높이를 정하지 않은 박스 메모의 가운데를 어림하는 높이 */
const BOX_MEMO_HEIGHT = 40

/** 형광펜과 함께 저장된 쪽 좌표: 앵커, 박스 메모 자리, 영역 메모의 쪽 크기 */
interface PlacedHighlight {
  readonly anchor: Anchor
  readonly box?: { readonly x: number; readonly y: number; readonly w: number; readonly h?: number }
  readonly pageSize?: readonly [number, number]
}

/** 쪽 편집 뒤의 형광펜. 원본 쪽을 뺐으면 null */
export function remapHighlight<T extends PlacedHighlight>(highlight: T, moves: ReadonlyMap<number, PageMove>, pageSizes: readonly (readonly [number, number])[]): T | null {
  const anchor = remapAnchor(highlight.anchor, moves, pageSizes)
  if (anchor === null) return null
  const { rotate } = moves.get(highlight.anchor.page)!
  const size = pageSizes[highlight.anchor.page] ?? [612, 792]
  const { box, pageSize } = highlight
  return {
    ...highlight,
    anchor,
    ...(box === undefined || rotate === 0 ? {} : { box: { ...box, ...rotateUpright(box.x, box.y, box.w, box.h ?? BOX_MEMO_HEIGHT, rotate, size) } }),
    ...(pageSize === undefined || (rotate !== 90 && rotate !== 270) ? {} : { pageSize: [pageSize[1], pageSize[0]] as const }),
  }
}

/** 「여백 자르기」의 여백(PDF 포인트) */
export interface CropMargins {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** Rust crop_pages 와 같은 계산: 음수는 0, 남는 쪽은 36pt 이상 */
function cropped(size: readonly [number, number], crop: CropMargins): [number, number] {
  return [
    Math.max(size[0] - Math.max(crop.left, 0) - Math.max(crop.right, 0), 36),
    Math.max(size[1] - Math.max(crop.top, 0) - Math.max(crop.bottom, 0), 36),
  ]
}

function shiftRect<R extends { readonly x: number; readonly y: number }>(rect: R, crop: CropMargins): R {
  return { ...rect, x: rect.x - Math.max(crop.left, 0), y: rect.y - Math.max(crop.top, 0) }
}

/** 여백을 자른 뒤 쪽 안의 높이 비율(책갈피 자리). size 는 자르기 전 쪽 */
export function shiftPageRatio(y: number, size: readonly [number, number], crop: CropMargins): number {
  return Math.min(Math.max((y * size[1] - Math.max(crop.top, 0)) / cropped(size, crop)[1], 0), 1)
}

/** 여백을 자른 뒤의 형광펜 */
export function shiftHighlight<T extends PlacedHighlight>(highlight: T, crop: CropMargins): T {
  return {
    ...highlight,
    anchor: { ...highlight.anchor, rects: highlight.anchor.rects.map((rect) => shiftRect(rect, crop)) },
    ...(highlight.box === undefined ? {} : { box: shiftRect(highlight.box, crop) }),
    ...(highlight.pageSize === undefined ? {} : { pageSize: cropped(highlight.pageSize, crop) }),
  }
}

/**
 * 노트(.canvas) JSON 안의 이 문서 좌표를 여백만큼 당긴다: 앵커의 rects, 발췌의 crop·글자·쪽 크기, 발췌 위 형광펜.
 * 발췌 crop 은 새 쪽 밖이면 노트를 읽지 못하므로 안으로 붙인다. 바뀐 것이 없으면 null.
 */
export function shiftDocumentReferences(value: unknown, docId: string, crop: CropMargins): unknown | null {
  if (![crop.left, crop.top, crop.right, crop.bottom].some((margin) => margin > 0)) return null
  let changed = false
  const record = (node: unknown): Record<string, unknown> | null => typeof node === 'object' && node !== null && !Array.isArray(node) ? node as Record<string, unknown> : null
  const isSelection = (node: unknown): boolean => record(record(node)?.anchor)?.docId === docId && isRect(record(node)?.crop)
  const shiftAll = (list: unknown): unknown => Array.isArray(list) ? list.map((rect) => isPoint(rect) ? shiftRect(rect, crop) : rect) : list
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit)
    const source = record(node)
    if (source === null) return node
    const next: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(source)) next[key] = visit(child)
    if (source.docId === docId && typeof source.page === 'number' && Array.isArray(next.rects)) {
      changed = true
      next.rects = shiftAll(next.rects)
    }
    if (isSelection(source)) {
      changed = true
      const pageSize = Array.isArray(source.pageSize) ? cropped(source.pageSize as unknown as [number, number], crop) : null
      const area = shiftRect(source.crop as AnchorRect, crop)
      if (pageSize === null) next.crop = area
      else {
        const x = Math.min(Math.max(area.x, 0), pageSize[0] - 1)
        const y = Math.min(Math.max(area.y, 0), pageSize[1] - 1)
        const right = Math.min(Math.max(area.x + area.w, x + 1), pageSize[0])
        const bottom = Math.min(Math.max(area.y + area.h, y + 1), pageSize[1])
        next.crop = { x, y, w: right - x, h: bottom - y }
        next.pageSize = pageSize
      }
      next.glyphs = shiftAll(next.glyphs)
    }
    // 발췌 위 형광펜은 docId 없이 블록 안에 쪽 좌표로 있다
    if (Array.isArray(next.highlights) && (isSelection(record(source.excerpt)?.selection) || isSelection(source.selection))) {
      next.highlights = next.highlights.map((item) => ({ ...(item as Record<string, unknown>), rects: shiftAll((item as Record<string, unknown>).rects) }))
    }
    return next
  }
  const result = visit(value)
  return changed ? result : null
}

function isPoint(value: unknown): value is { readonly x: number; readonly y: number } {
  return typeof value === 'object' && value !== null && typeof (value as { x?: unknown }).x === 'number' && typeof (value as { y?: unknown }).y === 'number'
}

/** 앵커를 새 쪽으로 옮긴다. 원본 쪽을 뺐으면 null */
export function remapAnchor(
  anchor: Anchor,
  moves: ReadonlyMap<number, PageMove>,
  pageSizes: readonly (readonly [number, number])[],
): Anchor | null {
  const move = moves.get(anchor.page)
  if (move === undefined) return null
  const size = pageSizes[anchor.page] ?? [612, 792]
  return {
    ...anchor,
    page: move.to,
    rects: anchor.rects.map((rect) => rotateRect(rect, move.rotate, size)),
  }
}

/**
 * 노트(.canvas) JSON 안의 이 문서 출처를 모두 옮긴다. 노트 형식을 몰라도 되도록
 * `docId` 와 숫자 `page` 를 함께 가진 객체를 찾아 쪽을 바꾸고, 같은 객체의 rects·crop 도 돌린다.
 * 바뀐 것이 있으면 새 값을, 없으면 null 을 돌려준다.
 */
export function remapDocumentReferences(
  value: unknown,
  docId: string,
  moves: ReadonlyMap<number, PageMove>,
  pageSizes: readonly (readonly [number, number])[],
): unknown | null {
  let changed = false
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit)
    if (typeof node !== 'object' || node === null) return node
    const record = node as Record<string, unknown>
    const next: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(record)) next[key] = visit(child)
    if (next.docId === docId && typeof next.page === 'number') {
      const move = moves.get(next.page)
      if (move !== undefined) {
        const size = pageSizes[next.page] ?? [612, 792]
        if (move.to !== next.page || move.rotate !== 0) changed = true
        if (Array.isArray(next.rects)) next.rects = (next.rects as AnchorRect[]).map((rect) => rotateRect(rect, move.rotate, size))
        if (isRect(next.crop)) next.crop = rotateRect(next.crop, move.rotate, size)
        next.page = move.to
      }
    }
    return next
  }
  const result = visit(value)
  return changed ? result : null
}

function isRect(value: unknown): value is AnchorRect {
  return typeof value === 'object' && value !== null
    && ['x', 'y', 'w', 'h'].every((key) => typeof (value as Record<string, unknown>)[key] === 'number')
}
