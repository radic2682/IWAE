import { escapeMarkdownText } from './markdownEditCodec'

/** 새 Markdown 문서 만들기의 이름 규칙(화면과 파일 쓰기가 같이 쓴다) */

const EXTENSION = /\.(?:md|markdown)$/iu

/** 입력한 이름에서 확장자(.md)를 떼어 낸다 */
export function stripMarkdownExtension(name: string): string {
  return name.trim().replace(EXTENSION, '')
}

function takenSet(existingFileNames: readonly string[]): Set<string> {
  return new Set(existingFileNames.map((name) => name.toLowerCase()))
}

/** 같은 폴더에 같은 이름의 .md 가 있는가(대소문자 무관) */
export function markdownNameTaken(existingFileNames: readonly string[], base: string): boolean {
  return takenSet(existingFileNames).has(`${base}.md`.toLowerCase())
}

/** 겹치지 않는 처음 이름: 「이름」, 「이름 (2)」, 「이름 (3)」… (파일 이름, 확장자 없이) */
export function uniqueMarkdownBase(existingFileNames: readonly string[], base: string): string {
  const taken = takenSet(existingFileNames)
  if (!taken.has(`${base}.md`.toLowerCase())) return base
  for (let copy = 2; ; copy += 1) {
    const candidate = `${base} (${copy})`
    if (!taken.has(`${candidate}.md`.toLowerCase())) return candidate
  }
}

/** 창을 열 때 미리 채워 둘 이름: 「제목 없는 Markdown」, 「제목 없는 Markdown 2」… */
export function suggestedMarkdownName(existingFileNames: readonly string[], base: string): string {
  if (!markdownNameTaken(existingFileNames, base)) return base
  for (let n = 2; ; n += 1) {
    if (!markdownNameTaken(existingFileNames, `${base} ${n}`)) return `${base} ${n}`
  }
}

/** 새 문서의 처음 글: 이름을 제목으로 하고, 아래에 바로 쓸 수 있게 빈 줄을 하나 둔다 */
export function newMarkdownContent(name: string): string {
  return `# ${escapeMarkdownText(name, false)}\n\n`
}
