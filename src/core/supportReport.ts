/**
 * 문제 보고서 만들기. 어떤 것도 자동으로 보내지 않는다 — 사용자가 미리 보고 GitHub 이슈로 열거나 파일로 저장한다.
 * 가리는 것: 경로(Vault 포함)·파일 이름·키/토큰·메일 주소·주소의 질의 문자열. 문서 글은 애초에 담지 않는다.
 */
import type { RecordedError } from './errorBuffer'

export const ISSUE_REPOSITORY = 'radic2682/IWAE'
/** 주소(질의 문자열 포함) 길이 제한: 이보다 길면 본문을 줄이고 전체는 복사해 붙여 넣게 한다 */
export const ISSUE_URL_LIMIT = 6000

const FILE_EXTENSIONS = 'pdf|md|markdown|txt|png|jpe?g|gif|webp|svg|zip|json|docx?|pptx?|xlsx?|csv|html?|epub|bib|ris'

// 공백이 든 폴더·파일 이름도 통째로 가린다: 뒤에 구분자가 오는 마디는 공백까지, 마지막 마디는 확장자까지,
// 확장자가 없으면 문장 부호나 뒤 문장이 분명한 자리(PATH_END) 앞까지 가린다. 가를 수 없으면 더 가리는 쪽
const PATH_CHAR = String.raw`[^\\/"'<>|*?:\n]`
const PATH_END = String.raw`(?:[A-Za-z]:|->|=>|[-–—][ \t]|(?:failed|not found|does not|could not|cannot|can't|was not|is not)\b)`
const LAST_CHAR = String.raw`[^\\/"'<>|*?:,;()\s.]|\.(?![ \t]|$)`
const PATH_TAIL = String.raw`(?:${PATH_CHAR}*[\\/]+)*(?:${PATH_CHAR}*?\.(?:${FILE_EXTENSIONS})\b|(?:${LAST_CHAR}|[ \t]+(?!${PATH_END})(?=${LAST_CHAR}))*)`
const ABSOLUTE_PATH_STARTS = [
  String.raw`(?<![A-Za-z0-9])[A-Za-z]:[\\/]+`,
  String.raw`\\\\(?=[^\\/\s"']+\\)`,
  String.raw`(?<![\w.:\-])\/(?:Users|home|Volumes|mnt|tmp|var|private)\/`,
]

export interface RedactionOptions {
  readonly vaultRoot?: string | null
  /** Vault 안의 파일·폴더 이름. 띄어쓰기가 있어도 어디서 끊기는지 알 수 있다 */
  readonly names?: readonly string[]
  /**
   * 앱 기록·오류인가. 확장자 앞의 낱말이 이름인지 문장인지 모르면 문장까지 가린다.
   * 사람이 쓴 설명에는 쓰지 않는다: 미리보기로 직접 볼 수 있고, 통째로 가리면 무슨 문제인지 읽을 수 없다
   */
  readonly log?: boolean
}

const OPENERS = '"\'「『“‘<|*?:'
/** 이 낱말 바로 뒤부터 파일 이름이다(앱·운영체제 오류 글의 말투). 이름 안에도 같은 낱말이 있을 수 있어 처음 나온 것만 본다 */
const NAME_LEAD = /^.*?\b(?:open|read|load|sav|writ|import|export|delet|remov|mov|renam|cop|find|found|access|pars|fail|error|process|index|file|document)[a-z]*(?:\s+(?:to|in|of|from|for|the|a|file|at|open|read|write|load|save))*\s+/iu

/** 경로 없이 이름만 나온 파일(「내 계획 초안.pdf」, "폴더/내 계획.pdf")을 띄어쓰기까지 가린다 */
function hideSpacedNames(text: string, log: boolean): string {
  // 따옴표 안에서 확장자로 끝나면 통째로 이름이다
  const quoted = new RegExp(`(["“「『])[^"“”「」『』\\n]*?\\.(${FILE_EXTENSIONS})(?=["”」』])`, 'giu')
  const result = text.replace(quoted, (_, open: string, extension: string) => `${open}<file>.${extension.toLowerCase()}`)
  if (!log) return result
  const bare = new RegExp(`([^${OPENERS}>\\n]*?)\\.(${FILE_EXTENSIONS})\\b`, 'giu')
  return result.split('\n').map((line) => {
    // 기록 줄 머리의 [날짜][시각][등급]
    const head = /^(?:\[[^\]]*\])+\s*/u.exec(line)?.[0] ?? ''
    return head + line.slice(head.length).replace(bare, (match, before: string, extension: string) => {
      if (before.trim() === '') return match
      const lead = NAME_LEAD.exec(before)?.[0] ?? /^\s*/u.exec(before)![0]
      return `${lead}<file>.${extension.toLowerCase()}`
    })
  }).join('\n')
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export function redactText(input: string, options: RedactionOptions = {}): string {
  let text = input
  // 1) Vault 경로(슬래시 두 가지, 대소문자 무시)를 먼저 자리표시자로
  const root = options.vaultRoot?.trim()
  if (root !== undefined && root !== '') {
    const flat = root.replace(/[\\/]+$/u, '')
    for (const variant of new Set([flat, flat.replaceAll('\\', '/'), flat.replaceAll('/', '\\')])) {
      text = text.replace(new RegExp(escapeRegExp(variant), 'giu'), '<vault>')
    }
    // Vault 안의 하위 폴더·파일 이름(공백이 있는 이름도)은 확장자까지 통째로 가린다
    const subpath = String.raw`<vault>(?:[\\/][^\\/"'<>|*?\n]+)*?[\\/][^\\/"'<>|*?\n]*?\.(?:${FILE_EXTENSIONS})\b`
    text = text.replace(new RegExp(subpath, 'giu'), (match) => `<vault>/<file>${match.slice(match.lastIndexOf('.')).toLowerCase()}`)
    // 확장자 없이 끝나는 하위 폴더 이름도 가린다
    text = text.replace(new RegExp(String.raw`<vault>[\\/]+(?=[^<\s\\/:"'|*?,;()])` + PATH_TAIL, 'giu'), '<vault>/<path>')
  }
  // 2) 주소는 질의·조각을 뗀다(토큰이 들어 있기 쉽다)
  text = text.replace(/(https?:\/\/[^\s?#"'<>)]+)[?#][^\s"'<>)]*/gu, '$1')
  // 3) 키·토큰
  text = text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gu, 'Bearer <redacted>')
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/gu, '<redacted-key>')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/gu, '<redacted-key>')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/gu, '<redacted-key>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?::fx)?/giu, '<redacted-key>')
    .replace(/\b(api[_-]?key|token|secret|password|authorization)(["']?\s*[:=]\s*["']?)[^\s"'&,;]+/giu, '$1$2<redacted>')
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}/gu, '<redacted>')
  // 4) 메일
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu, '<email>')
  // 5) 남은 절대 경로: 드라이브·UNC·홈·흔한 루트
  for (const start of ABSOLUTE_PATH_STARTS) text = text.replace(new RegExp(start + PATH_TAIL, 'giu'), '<path>')
  // 6) Vault 가 아는 이름. 긴 것부터 가려야 이름이 다른 이름에 든 것도 남지 않는다. 짧거나 흔한 한 낱말 폴더 이름은 두고 간다
  const lower = text.toLowerCase()
  const names = [...new Set(options.names ?? [])].filter((item) => item.length > 2 && /[\s.]/u.test(item) && lower.includes(item.toLowerCase()))
  for (const name of names.sort((a, b) => b.length - a.length)) {
    const extension = new RegExp(`\\.(?:${FILE_EXTENSIONS})$`, 'iu').exec(name)?.[0].toLowerCase()
    text = text.replace(new RegExp(escapeRegExp(name), 'giu'), () => (extension === undefined ? '<name>' : `<file>${extension}`))
  }
  // 7) 띄어쓰기가 있는 이름. 주소는 빼고 본다
  text = text.split(/(https?:\/\/[^\s"'<>)]+)/u).map((part, index) => (index % 2 === 1 ? part : hideSpacedNames(part, options.log === true))).join('')
  // 8) 남은 파일 이름(확장자 있는 낱말). 주소 안의 경로 조각은 남긴다
  text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}_/.:-])[^\\s"'<>|/\\\\:*?]+\\.(?:${FILE_EXTENSIONS})\\b`, 'giu'), (match) => {
    const extension = match.slice(match.lastIndexOf('.'))
    return `<file>${extension.toLowerCase()}`
  })
  return text
}

export interface ReportInput {
  readonly description: string
  readonly appVersion: string
  readonly os: string
  readonly includeLogs: boolean
  readonly logLines: readonly string[]
  readonly errors: readonly RecordedError[]
  readonly vaultRoot?: string | null
  /** Vault 안의 파일·폴더 이름 */
  readonly names?: readonly string[]
}

export interface BuiltReport {
  /** 이슈 제목(설명의 첫 줄) */
  readonly title: string
  /** 이슈 본문(설명 + 환경 + 첨부 기록) */
  readonly body: string
  /** 기록 없이 설명과 환경만 */
  readonly summary: string
  readonly logText: string
}

const MAX_LOG_LINES = 120
const MAX_LINE = 300

export function redactedLogText(input: ReportInput): string {
  const options = { vaultRoot: input.vaultRoot ?? null, names: input.names ?? [], log: true }
  const lines = input.logLines.slice(-MAX_LOG_LINES).map((line) => redactText(line, options).slice(0, MAX_LINE))
  const errors = input.errors.slice(-30).map((error) => {
    const head = `${error.at} [${error.kind}] ${redactText(error.message, options)}`.slice(0, MAX_LINE * 2)
    const stack = error.stack === undefined
      ? ''
      : `\n${redactText(error.stack, options).split('\n').slice(0, 8).map((line) => line.slice(0, MAX_LINE)).join('\n')}`
    return head + stack
  })
  return [
    '--- app log (recent) ---',
    lines.length === 0 ? '(empty)' : lines.join('\n'),
    '--- frontend errors ---',
    errors.length === 0 ? '(none)' : errors.join('\n'),
  ].join('\n')
}

export function buildReport(input: ReportInput): BuiltReport {
  const options = { vaultRoot: input.vaultRoot ?? null, names: input.names ?? [] }
  const description = redactText(input.description.trim(), options)
  const summary = [
    '### Description',
    description === '' ? '(none)' : description,
    '',
    '### Environment',
    `- IWAE: ${input.appVersion}`,
    `- OS: ${input.os}`,
  ].join('\n')
  const logText = input.includeLogs ? redactedLogText(input) : ''
  const body = input.includeLogs ? `${summary}\n\n### Logs\n\`\`\`\n${logText}\n\`\`\`\n` : `${summary}\n`
  // 제목도 공개된다: 가린 글에서 뽑는다
  const title = (description.split('\n')[0] ?? '').slice(0, 80) || 'Problem report'
  return { title, body, summary, logText }
}

export interface IssueLink {
  readonly url: string
  /** 기록이 주소에 다 들어가지 않아 클립보드로 복사해 붙여 넣어야 하는가 */
  readonly needsPaste: boolean
}

export function buildIssueUrl(report: BuiltReport, input: Pick<ReportInput, 'includeLogs'>): IssueLink {
  const make = (body: string) => `https://github.com/${ISSUE_REPOSITORY}/issues/new?title=${encodeURIComponent(report.title)}&body=${encodeURIComponent(body)}`
  const full = make(report.body)
  if (full.length <= ISSUE_URL_LIMIT) return { url: full, needsPaste: false }
  const note = input.includeLogs ? '\n\n(The log was too long for the link: it is on the clipboard. Paste it here.)\n' : ''
  const short = make(`${report.summary}${note}`)
  return { url: short.length <= ISSUE_URL_LIMIT ? short : make(report.summary.slice(0, 1500)), needsPaste: true }
}

export function osLabel(userAgent: string, platform: string): string {
  if (/Windows NT 10/iu.test(userAgent)) return 'Windows 10/11'
  if (/Windows/iu.test(userAgent)) return 'Windows'
  if (/Mac OS X|Macintosh/iu.test(userAgent)) return 'macOS'
  if (/Linux/iu.test(userAgent)) return 'Linux'
  return platform || 'unknown'
}
