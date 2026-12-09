/**
 * PDF 그림 상자: 그림 형식 알아보기, 놓을 자리·크기 계산, 모서리로 크기 바꾸기. 화면이나 파일을 모르는 순수 계산이라 시험하기 쉽다.
 * 좌표·크기는 모두 쪽 좌표(points)다.
 */

import { IMAGE_BOX_MIN_SIZE } from './pdfOverlays'

/** 그림 한 장의 크기 한도 */
export const MAX_PDF_IMAGE_BYTES = 25 * 1024 * 1024

export type PdfImageType = 'png' | 'jpg' | 'webp' | 'gif'

const MIME_TYPES: Readonly<Record<PdfImageType, string>> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

/** 확장자 → 그림 형식(없으면 null). jpeg 는 jpg 로 본다 */
export function imageTypeOfName(name: string): PdfImageType | null {
  const extension = /\.([^.\\/]+)$/u.exec(name)?.[1]?.toLowerCase()
  if (extension === 'png' || extension === 'webp' || extension === 'gif') return extension
  return extension === 'jpg' || extension === 'jpeg' ? 'jpg' : null
}

/** 파일 앞머리 바이트로 형식을 알아본다. 이름이나 MIME 이 거짓이어도 속지 않는다 */
export function sniffImageType(bytes: Uint8Array): PdfImageType | null {
  const at = (index: number) => bytes[index] ?? -1
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) return 'png'
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'jpg'
  // GIF87a · GIF89a
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38 && (at(4) === 0x37 || at(4) === 0x39) && at(5) === 0x61) return 'gif'
  // RIFF....WEBP
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return 'webp'
  return null
}

export function imageMimeOf(type: PdfImageType): string {
  return MIME_TYPES[type]
}

/** 파일 이름에 붙일 확장자 */
export function imageExtensionOf(type: PdfImageType): string {
  return type
}

/** 픽셀 크기 → 쪽 좌표 크기: 96 dpi 로 보고 points(72 dpi)로 바꾼다 */
export function pixelsToPoints(pixels: number): number {
  return pixels * 0.75
}

export interface Size {
  readonly w: number
  readonly h: number
}

export interface PageSize {
  readonly width: number
  readonly height: number
}

/** 쪽에 처음 놓을 때 차지할 수 있는 가장 큰 비율 */
export const IMAGE_FIT_RATIO = 0.85

/**
 * 처음 놓을 크기: 원래 픽셀 크기를 96 dpi 기준 points 로 바꾸고, 쪽 폭·높이의 85% 안에 들게 줄인다. 키우지는 않는다.
 */
export function fitImageSize(naturalPx: Size, page: PageSize): Size {
  const w = pixelsToPoints(Math.max(naturalPx.w, 1))
  const h = pixelsToPoints(Math.max(naturalPx.h, 1))
  const scale = Math.min(1, (page.width * IMAGE_FIT_RATIO) / w, (page.height * IMAGE_FIT_RATIO) / h)
  return { w: w * scale, h: h * scale }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/** 여러 장을 한꺼번에 놓을 때 한 장마다 어긋나게 둘 거리(points) */
export const IMAGE_STACK_OFFSET = 14

/**
 * 쪽에서 지금 보이는 부분(visible: 쪽 좌표의 위·아래)의 한가운데에 놓는다. 보이는 부분을 모르면 쪽 가운데.
 * index 번째 그림은 그만큼 어긋나게 놓는다. 쪽 밖으로 나가지 않는다.
 */
export function centerImageInView(size: Size, page: PageSize, visible?: { readonly top: number; readonly bottom: number }, index = 0): { x: number; y: number } {
  const top = visible === undefined ? 0 : clamp(visible.top, 0, page.height)
  const bottom = visible === undefined ? page.height : clamp(visible.bottom, 0, page.height)
  const middle = bottom > top ? (top + bottom) / 2 : page.height / 2
  const shift = index * IMAGE_STACK_OFFSET
  return {
    x: clamp((page.width - size.w) / 2 + shift, 0, page.width - size.w),
    y: clamp(middle - size.h / 2 + shift, 0, page.height - size.h),
  }
}

/** 놓은 자리(쪽 좌표)에 상자 왼쪽 위 모서리를 둔다. 쪽 안에 들게 조인다. index 번째는 어긋나게 */
export function dropImagePosition(size: Size, page: PageSize, point: { readonly x: number; readonly y: number }, index = 0): { x: number; y: number } {
  const shift = index * IMAGE_STACK_OFFSET
  return {
    x: clamp(point.x + shift, 0, page.width - size.w),
    y: clamp(point.y + shift, 0, page.height - size.h),
  }
}

export type ImageCorner = 'nw' | 'ne' | 'sw' | 'se'

export interface ImageRect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/**
 * 모서리 손잡이를 (dx, dy) 만큼 끌었을 때의 새 상자. 맞은편 모서리는 붙든다.
 * keepRatio 면 가로세로 비율을 지키고(더 많이 움직인 쪽을 따른다), 아니면(Shift) 자유롭게 바꾼다.
 * 쪽 밖으로 나가지 않고, 한 변은 IMAGE_BOX_MIN_SIZE 보다 작아지지 않는다(뒤집히지도 않는다).
 */
export function resizeImageBox(box: ImageRect, corner: ImageCorner, dx: number, dy: number, keepRatio: boolean, page: PageSize, xRange: readonly [number, number] = [0, page.width]): ImageRect {
  const left = corner === 'nw' || corner === 'sw'
  const top = corner === 'nw' || corner === 'ne'
  // 맞은편(붙든) 모서리에서 쪽 가장자리까지 늘어날 수 있는 길이
  const roomW = left ? box.x + box.w - xRange[0] : xRange[1] - box.x
  const roomH = top ? box.y + box.h : page.height - box.y
  let w = box.w + (left ? -dx : dx)
  let h = box.h + (top ? -dy : dy)
  if (keepRatio) {
    const minScale = IMAGE_BOX_MIN_SIZE / Math.min(box.w, box.h)
    const maxScale = Math.min(roomW / box.w, roomH / box.h)
    const scale = clamp(Math.max(w / box.w, h / box.h), Math.min(minScale, maxScale), maxScale)
    w = box.w * scale
    h = box.h * scale
  } else {
    w = clamp(w, IMAGE_BOX_MIN_SIZE, roomW)
    h = clamp(h, IMAGE_BOX_MIN_SIZE, roomH)
  }
  return { x: left ? box.x + box.w - w : box.x, y: top ? box.y + box.h - h : box.y, w, h }
}

/**
 * 「원래 크기」: 그림의 원래 픽셀 크기(96 dpi → points)로 되돌린다. 쪽보다 크면 쪽에 맞게만 줄이고,
 * 왼쪽 위 자리는 그대로 두되 쪽 밖으로 나가면 안으로 민다.
 */
export function naturalImageBox(box: ImageRect, naturalPx: Size, page: PageSize, xRange: readonly [number, number] = [0, page.width]): ImageRect {
  const natural = { w: pixelsToPoints(Math.max(naturalPx.w, 1)), h: pixelsToPoints(Math.max(naturalPx.h, 1)) }
  const scale = Math.min(1, page.width / natural.w, page.height / natural.h)
  const w = natural.w * scale
  const h = natural.h * scale
  return { x: clamp(box.x, xRange[0], Math.max(xRange[1] - w, xRange[0])), y: clamp(box.y, 0, page.height - h), w, h }
}
