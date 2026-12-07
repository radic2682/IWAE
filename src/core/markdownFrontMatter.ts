/** 문서 맨 앞의 YAML 앞머리(--- … ---). Obsidian·Jekyll·IWAE 내보내기가 쓴다 */
const FRONT_MATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u
/** 앞머리 안의 줄: 주석, 들여쓴 줄, `- 항목`, `키: 값`, 빈 줄 */
const YAML_LINE = /^(?:\s*#.*|\s+\S.*|-(?:\s.*)?|[^\s:#-][^:]*:(?:\s.*)?|\s*)$/u

/**
 * 문서 맨 앞의 YAML 앞머리와 본문을 가른다. front 는 원문 그대로(줄바꿈 포함, 맨 앞 BOM 은 뗀다), 앞머리가 없으면 빈 글이다.
 * YAML 로 읽히지 않는 --- 는 앞머리로 보지 않는다.
 */
export function splitFrontMatter(markdown: string): { readonly front: string; readonly body: string } {
  if (markdown.charCodeAt(0) === 0xfeff) markdown = markdown.slice(1)
  const match = FRONT_MATTER.exec(markdown)
  if (match === null) return { front: '', body: markdown }
  const lines = (match[1] ?? '').split(/\r?\n/u)
  if (!lines.every((line) => YAML_LINE.test(line))) return { front: '', body: markdown }
  const first = lines.find((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
  if (first !== undefined && !/^[^\s:#-][^:]*:/u.test(first)) return { front: '', body: markdown }
  return { front: match[0], body: markdown.slice(match[0].length) }
}
