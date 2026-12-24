import { useEffect, useRef } from 'react'
import { createImageBox, type PdfImageBox } from '../core/pdfOverlays'
import { centerImageInView, dropImagePosition, fitImageSize, imageTypeOfName, type PageSize, type PdfImageType, type Size } from '../core/pdfImages'
import { modalDialogOpen } from '../ui/modalOpen'
import { t } from '../i18n'

/** 그림 파일인가(MIME 이나 확장자로. 실제 형식은 저장할 때 앞머리 바이트로 다시 본다) */
export function looksLikeImageFile(file: { readonly type: string; readonly name: string }): boolean {
  return file.type.startsWith('image/') || imageTypeOfName(file.name) !== null
}

/** 붙이기·끌어 놓기에 실려 온 그림 파일들 */
export function imageFilesOf(data: Pick<DataTransfer, 'items' | 'files'> | null): File[] {
  if (data === null) return []
  const fromItems: File[] = []
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
    const file = item.getAsFile()
    if (file !== null) fromItems.push(file)
  }
  if (fromItems.length > 0) return fromItems
  return Array.from(data.files ?? []).filter((file) => looksLikeImageFile(file))
}

/** 붙여 넣기를 가로채면 안 되는 자리인가: 글을 쓰는 칸(입력·글 상자 편집·다른 편집기) */
export function pasteBelongsToEditor(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/iu.test(target.tagName))
}

/**
 * 이 PDF 칸이 마지막으로 만진 칸일 때(enabled) 붙여 넣은 그림을 받는다. 클립보드에 그림이 없거나(글만 있거나),
 * 글을 쓰는 칸에서 붙이거나, 모달 창이 떠 있으면 건드리지 않는다.
 */
export function useImagePaste(enabled: boolean, onImages: (files: File[]) => void): void {
  const handler = useRef(onImages)
  handler.current = onImages
  useEffect(() => {
    if (!enabled) return undefined
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || pasteBelongsToEditor(event.target) || modalDialogOpen()) return
      const files = imageFilesOf(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      handler.current(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [enabled])
}

/** 저장을 마친 그림 하나 */
export interface StoredImage {
  readonly src: string
  readonly type: PdfImageType
  /** 원래 픽셀 크기 */
  readonly natural: Size
  readonly alt?: string
}

/** 넣을 자리: 쪽에서 지금 보이는 부분의 가운데(붙이기·단추) 또는 놓은 점(끌어 놓기) */
export type ImagePlacement =
  | { readonly kind: 'view'; readonly page: number; readonly visible?: { readonly top: number; readonly bottom: number } }
  | { readonly kind: 'point'; readonly page: number; readonly point: { readonly x: number; readonly y: number } }

/** 저장한 그림들로 그림 상자를 만든다(장마다 조금씩 어긋나게). 크기는 처음 놓는 크기 규칙을 따른다 */
export function buildImageBoxes(images: readonly StoredImage[], placement: ImagePlacement, page: PageSize): PdfImageBox[] {
  return images.map((image, index) => {
    const size = fitImageSize(image.natural, page)
    const at = placement.kind === 'point'
      ? dropImagePosition(size, page, placement.point, index)
      : centerImageInView(size, page, placement.visible, index)
    return createImageBox(placement.page, at.x, at.y, size.w, size.h, image.src, image.alt)
  })
}

/** 그림을 넣지 못했을 때 알릴 글 */
export function imageProblemMessage(problem: 'too-large' | 'unsupported'): string {
  return problem === 'too-large' ? t('그림이 너무 큽니다. 25MB 이하만 넣을 수 있습니다.') : t('이 그림 형식은 넣을 수 없습니다.')
}


/** 쪽 배치 상자(문서 안 좌표) 하나 */
export interface PlacedPageBox {
  readonly top: number
  readonly height: number
  readonly left: number
  readonly width: number
}

/**
 * 문서 안 한 점(sx, sy: 쪽을 올려 둔 상자의 왼쪽 위 기준 화면 px)이 어느 쪽의 어디인지(쪽 좌표). 쪽 위가 아니면 null.
 * contentLeft 는 쪽들이 놓인 영역의 왼쪽 여백이다.
 */
export function pageHitAtPoint(
  boxes: readonly PlacedPageBox[],
  contentLeft: number,
  pageSizes: readonly (readonly [number, number])[],
  sx: number,
  sy: number,
): { readonly page: number; readonly point: { readonly x: number; readonly y: number } } | null {
  for (let page = 0; page < boxes.length; page++) {
    const box = boxes[page]
    const size = pageSizes[page]
    if (box === undefined || size === undefined || size[0] <= 0 || box.width <= 0) continue
    const left = contentLeft + box.left
    if (sx < left || sx > left + box.width || sy < box.top || sy > box.top + box.height) continue
    const scale = box.width / size[0]
    return { page, point: { x: (sx - left) / scale, y: (sy - box.top) / scale } }
  }
  return null
}

/** 탐색기에서 끌어다 놓은 그림 파일을 PDF 칸이 받게 알리는 이벤트(칸의 바깥 상자에 쏜다) */
export const PDF_IMAGE_DROP_EVENT = 'iwae:pdf-image-drop'
export interface PdfImageDropDetail {
  readonly paths: readonly string[]
  readonly point: { readonly x: number; readonly y: number }
}

/**
 * 탐색기에서 놓은 파일 중 그림을 PDF 쪽이나 Markdown 편집 칸 위에 놓은 것이면 그 칸에 넘기고,
 * 나머지 경로만 돌려준다. 칸 위가 아니면 아무것도 건드리지 않고 그대로 돌려준다.
 */
export function routeImageDrop(paths: readonly string[], point: { readonly x: number; readonly y: number } | undefined, root: Document = document): readonly string[] {
  if (point === undefined) return paths
  const images = paths.filter((path) => imageTypeOfName(path) !== null)
  if (images.length === 0) return paths
  const pane = root.elementFromPoint(point.x, point.y)?.closest('[data-pdf-pane], [data-md-edit-pane]')
  if (pane == null) return paths
  pane.dispatchEvent(new CustomEvent<PdfImageDropDetail>(PDF_IMAGE_DROP_EVENT, { detail: { paths: images, point } }))
  return paths.filter((path) => imageTypeOfName(path) === null)
}
