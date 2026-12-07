import { chooseImageName, imageLink, MARKDOWN_IMAGE_DIR, type ExistingImage } from '../core/markdownImage'

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export interface SavedMarkdownImage {
  /** 문서에 적을 상대 링크(images/…) */
  readonly link: string
  readonly absolutePath: string
  /** 같은 그림이 이미 있어 새로 쓰지 않았다 */
  readonly reused: boolean
}

export interface ImageFileIo {
  readonly join: (...parts: string[]) => Promise<string>
  readonly mkdir: (path: string) => Promise<void>
  readonly list: (directory: string) => Promise<readonly ExistingImage[]>
  readonly read: (path: string) => Promise<Uint8Array>
  readonly write: (path: string, bytes: Uint8Array) => Promise<void>
}

async function tauriIo(): Promise<ImageFileIo> {
  const { join } = await import('@tauri-apps/api/path')
  const fs = await import('@tauri-apps/plugin-fs')
  return {
    join: (...parts) => join(...(parts as [string, ...string[]])),
    mkdir: (path) => fs.mkdir(path, { recursive: true }),
    list: async (directory) => {
      if (!(await fs.exists(directory))) return []
      const entries = await fs.readDir(directory)
      const files: ExistingImage[] = []
      for (const entry of entries) {
        if (!entry.isFile) continue
        const info = await fs.stat(await join(directory, entry.name)).catch(() => null)
        files.push({ name: entry.name, size: info?.size ?? -1 })
      }
      return files
    },
    read: (path) => fs.readFile(path),
    write: (path, bytes) => fs.writeFile(path, bytes),
  }
}

/**
 * 그림을 문서 옆 images/ 폴더에 둔다. 같은 내용의 파일이 이미 있으면 그 파일의 링크를 돌려주고 새로 쓰지 않는다.
 * documentAbsolutePath 는 문서 파일의 절대 경로다.
 */
export async function saveMarkdownImage(documentAbsolutePath: string, bytes: Uint8Array, extension: string, now: Date = new Date(), io?: ImageFileIo): Promise<SavedMarkdownImage> {
  const files = io ?? await tauriIo()
  const normalized = documentAbsolutePath.replaceAll('\\', '/')
  const slash = normalized.lastIndexOf('/')
  const documentName = normalized.slice(slash + 1)
  const documentDirectory = slash <= 0 ? '' : normalized.slice(0, slash)
  const directory = await files.join(documentDirectory === '' ? '/' : documentDirectory, MARKDOWN_IMAGE_DIR)
  await files.mkdir(directory)
  const existing = await files.list(directory)
  const hash = await sha256Hex(bytes)
  // 크기가 같은 파일만 읽어 견준다
  let identical: string | null = null
  for (const file of existing) {
    if (file.size !== bytes.length) continue
    try {
      if (await sha256Hex(await files.read(await files.join(directory, file.name))) === hash) {
        identical = file.name
        break
      }
    } catch {
      // 읽을 수 없는 파일은 건너뛴다
    }
  }
  const chosen = chooseImageName(documentName, now, extension, existing.map((file) => file.name), identical)
  const absolutePath = await files.join(directory, chosen.name)
  if (!chosen.reused) await files.write(absolutePath, bytes)
  return { link: imageLink(chosen.name), absolutePath, reused: chosen.reused }
}
