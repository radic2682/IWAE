import { createImageUrlCache, fileStamp } from '../core/blobUrlCache'
import { isSafeImageSrc, PDF_IMAGE_DIR } from '../core/pdfOverlays'
import { imageMimeOf, imageTypeOfName, MAX_PDF_IMAGE_BYTES, sniffImageType, type PdfImageType, type Size } from '../core/pdfImages'
import type { VaultHandle } from './vault'

/** 그림을 넣지 못한 까닭 */
export type PdfImageProblem = 'too-large' | 'unsupported'

export class PdfImageError extends Error {
  constructor(readonly problem: PdfImageProblem) {
    super(problem)
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Vault 기준 경로 → 컴퓨터의 절대 경로(굽기가 읽을 파일). 안전하지 않은 경로면 null */
export function pdfImageAbsolutePath(vaultRoot: string, src: string): string | null {
  return isSafeImageSrc(src) ? `${vaultRoot.replace(/[\\/]+$/u, '')}/${src}` : null
}

/**
 * 그림 바이트를 `.iwae/pdf-images/<sha256>.<형식>` 로 둔다. 같은 그림은 한 번만 쓴다(이름이 내용의 해시다).
 * 앞머리 바이트로 형식을 알아보고, 25MB 를 넘거나 PNG·JPEG·WebP·GIF 가 아니면 PdfImageError.
 */
export async function storePdfImage(vault: VaultHandle, bytes: Uint8Array): Promise<{ readonly src: string; readonly type: PdfImageType }> {
  if (bytes.length > MAX_PDF_IMAGE_BYTES) throw new PdfImageError('too-large')
  const type = sniffImageType(bytes)
  if (type === null) throw new PdfImageError('unsupported')
  const src = `${PDF_IMAGE_DIR}/${await sha256Hex(bytes)}.${type}`
  const absolute = pdfImageAbsolutePath(vault.root, src)
  if (absolute === null) throw new PdfImageError('unsupported')
  const { exists, mkdir, rename, writeFile } = await import('@tauri-apps/plugin-fs')
  if (await exists(absolute)) return { src, type }
  const { join } = await import('@tauri-apps/api/path')
  await mkdir(await join(vault.root, ...PDF_IMAGE_DIR.split('/')), { recursive: true })
  // 쓰다 끊겨도 이름이 맞는 깨진 파일이 남지 않게 임시 이름으로 쓰고 옮긴다
  const temporary = `${absolute}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await writeFile(temporary, bytes)
  await rename(temporary, absolute)
  return { src, type }
}

/** 그림 파일 → blob 주소(크기·개수 한도로 오래된 것은 revoke, 파일이 바뀌면 다시 읽는다). 못 읽으면 null */
const imageUrls = createImageUrlCache()

export function loadPdfImageUrl(vault: VaultHandle, src: string): Promise<string | null> {
  const absolute = pdfImageAbsolutePath(vault.root, src)
  if (absolute === null) return Promise.resolve(null)
  const fs = import('@tauri-apps/plugin-fs')
  const probe = async () => {
    const { stat } = await fs
    const info = await stat(absolute)
    return info.size > MAX_PDF_IMAGE_BYTES ? null : fileStamp(info)
  }
  const load = async () => {
    try {
      const { readFile } = await fs
      const bytes = await readFile(absolute)
      if (bytes.length > MAX_PDF_IMAGE_BYTES) return null
      const type = imageTypeOfName(src) ?? sniffImageType(bytes)
      if (type === null) return null
      return { url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageMimeOf(type) })), bytes: bytes.length }
    } catch {
      return null
    }
  }
  return imageUrls.get(absolute, probe, load)
}

/** 그림의 원래 픽셀 크기. 못 읽으면 null */
export function readImageSize(bytes: Uint8Array, type: PdfImageType): Promise<Size | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageMimeOf(type) }))
    const image = new Image()
    const done = (size: Size | null) => {
      URL.revokeObjectURL(url)
      resolve(size)
    }
    image.onload = () => done(image.naturalWidth > 0 && image.naturalHeight > 0 ? { w: image.naturalWidth, h: image.naturalHeight } : null)
    image.onerror = () => done(null)
    image.src = url
  })
}
