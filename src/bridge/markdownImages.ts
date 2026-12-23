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

/** 문서 옆 images/ 를 가리키는 링크(IWAE 가 붙여 넣은 그림의 자리) */
const IMAGE_REFERENCE = /(?<=[(<"'=]|\]:[ \t]*)(?:\.\/)?images\/[^\s()<>"'?#\\/]+(?=[\s)>"'?#]|$)/gu

function referencedName(reference: string): string {
  const name = reference.slice(reference.indexOf('images/') + 'images/'.length)
  try { return decodeURIComponent(name) } catch { return name }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/**
 * 문서를 다른 폴더로 옮긴 뒤, 문서가 가리키는 옆 images/ 그림을 새 자리에도 둔다. 같은 이름의 다른 파일이 있으면
 * 번호를 붙이고 링크를 고친다. 옛 그림은 지우지 않는다: 하위 폴더의 문서나 노트가 쓰는지 알 수 없다.
 */
export async function relocateMarkdownImages(fromDirectory: string, documentPath: string): Promise<void> {
  const toDirectory = documentPath.slice(0, Math.max(documentPath.lastIndexOf('/'), documentPath.lastIndexOf('\\')))
  const key = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/u, '').toLowerCase()
  if (key(fromDirectory) === key(toDirectory)) return
  const { join } = await import('@tauri-apps/api/path')
  const { exists, mkdir, readFile, writeFile, writeTextFile } = await import('@tauri-apps/plugin-fs')
  // BOM 은 남긴다. UTF-8 이 아닌 파일은 건드리지 않는다
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(documentPath))
  const references = [...new Set(text.match(IMAGE_REFERENCE) ?? [])]
  if (references.length === 0) return
  const source = await join(fromDirectory, MARKDOWN_IMAGE_DIR)
  const target = await join(toDirectory, MARKDOWN_IMAGE_DIR)
  const links = new Map<string, string>()
  const copied = new Map<string, string>()
  for (const reference of references) {
    const name = referencedName(reference)
    if (name === '' || name === '.' || name === '..' || /[\\/]/u.test(name)) continue
    const from = await join(source, name)
    if (!(await exists(from))) continue
    let chosen = copied.get(name)
    if (chosen === undefined) {
      const bytes = await readFile(from)
      await mkdir(target, { recursive: true })
      const dot = name.lastIndexOf('.')
      const [stem, extension] = dot <= 0 ? [name, ''] : [name.slice(0, dot), name.slice(dot)]
      chosen = name
      for (let copy = 2; ; copy += 1) {
        const path = await join(target, chosen)
        if (!(await exists(path))) {
          await writeFile(path, bytes)
          break
        }
        if (sameBytes(await readFile(path), bytes)) break
        chosen = `${stem}-${copy}${extension}`
      }
      copied.set(name, chosen)
    }
    if (chosen !== name) links.set(reference, imageLink(encodeURI(chosen)))
  }
  if (links.size > 0) await writeTextFile(documentPath, text.replace(IMAGE_REFERENCE, (reference) => links.get(reference) ?? reference))
}
