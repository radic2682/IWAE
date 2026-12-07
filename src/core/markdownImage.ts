/**
 * Markdown 문서에 붙여 넣거나 끌어 놓은 그림의 이름 · 링크 규칙(순수 계산).
 * 그림은 문서 옆 `images/` 폴더에 `<문서이름>-YYYYMMDD-HHmmss.<확장자>` 로 둔다. 같은 그림이 이미 있으면 그 파일을 다시 쓴다.
 */

export const MARKDOWN_IMAGE_DIR = 'images'

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
}
const KNOWN_EXTENSIONS = new Set(Object.values(EXTENSIONS))

/** 그림 파일(또는 클립보드 그림)의 확장자: 파일 이름의 것이 알려진 것이면 그것, 아니면 형식에서, 모르면 png */
export function imageExtensionFor(fileName: string, mime: string): string {
  const fromName = /\.([A-Za-z0-9]+)$/u.exec(fileName)?.[1]?.toLowerCase()
  if (fromName !== undefined && KNOWN_EXTENSIONS.has(fromName === 'jpeg' ? 'jpg' : fromName)) return fromName === 'jpeg' ? 'jpg' : fromName
  return EXTENSIONS[mime.toLowerCase()] ?? 'png'
}

const two = (value: number): string => String(value).padStart(2, '0')

/** 지역 시각 → YYYYMMDD-HHmmss */
export function imageStamp(date: Date): string {
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
}

/** 문서 파일 이름(확장자 포함) → 그림 이름에 쓸 앞 글. 빈칸은 -, 파일 이름·링크에 곤란한 글자는 뗀다 */
export function imageBaseName(documentFileName: string): string {
  const stem = documentFileName.replace(/\.(?:md|markdown)$/iu, '')
  const clean = stem.replace(/\s+/gu, '-').replace(/[<>:"/\\|?*()[\]%#]/gu, '').replace(/^[-.]+|[-.]+$/gu, '')
  return clean === '' ? 'image' : clean
}

/** 그림 파일 이름. suffix 는 같은 초에 겹칠 때 붙는 번호(2 부터) */
export function imageFileName(documentFileName: string, date: Date, extension: string, suffix = 1): string {
  return `${imageBaseName(documentFileName)}-${imageStamp(date)}${suffix > 1 ? `-${suffix}` : ''}.${extension}`
}

/** 문서 안에 적을 상대 링크 */
export function imageLink(fileName: string): string {
  return `${MARKDOWN_IMAGE_DIR}/${fileName}`
}

export interface ExistingImage {
  readonly name: string
  readonly size: number
}

/**
 * 어느 이름으로 둘지 정한다. identical 은 같은 내용으로 확인된 파일 이름이다(있으면 그것을 쓴다).
 * 그 밖에는 새 이름을 만들고, 같은 이름이 이미 있으면(대소문자 무시) 번호를 붙인다.
 */
export function chooseImageName(documentFileName: string, date: Date, extension: string, existingNames: readonly string[], identical: string | null): { readonly name: string; readonly reused: boolean } {
  if (identical !== null) return { name: identical, reused: true }
  const taken = new Set(existingNames.map((name) => name.toLowerCase()))
  for (let suffix = 1; ; suffix += 1) {
    const name = imageFileName(documentFileName, date, extension, suffix)
    if (!taken.has(name.toLowerCase())) return { name, reused: false }
  }
}

/** 이 파일이 그림인가(끌어 놓기 · 붙여넣기에서 그림만 고른다) */
export function isImageFile(file: { readonly name: string; readonly type: string }): boolean {
  return file.type.toLowerCase().startsWith('image/') || (file.type === '' && KNOWN_EXTENSIONS.has(/\.([A-Za-z0-9]+)$/u.exec(file.name)?.[1]?.toLowerCase() ?? ''))
}
