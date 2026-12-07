import MarkdownIt from 'markdown-it'
import { splitFrontMatter } from './markdownFrontMatter'

/**
 * Markdown 글 ↔ 편집기 문서(ProseMirror JSON). 「편집」 보기가 쓴다.
 *
 * - 읽기 화면과 같은 GFM(표·취소선·할 일 목록·HTML 조각)을 읽는다. 읽기 화면이 그리지 않는 것(수식·각주)은 일반 글로 둔다.
 * - 쓸 때는 되도록 원문의 모양을 따른다: 글머리 기호(- * +), 굵게·기울임 기호, 번호 목록의 시작·번호 방식, 느슨한 목록, 수평선 기호.
 *   그래도 모양이 달라지는 것(줄 맞춰 쓴 표의 빈칸, 밑줄 제목, 들여쓴 코드, 참조 링크 정의 …)은 roundTripChanges 가 알아낸다.
 * - 앞머리(YAML)는 편집기에 넣지 않는다(splitFrontMatter 로 떼어 두었다가 저장할 때 그대로 붙인다).
 * - HTML 조각(블록·인라인)은 편집기가 모르는 채로 원문 그대로 지닌다.
 */

export interface DocMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface DocNode {
  type: string
  attrs?: Record<string, unknown>
  content?: DocNode[]
  text?: string
  marks?: DocMark[]
}

const parser = new MarkdownIt('default', { html: true, linkify: false, typographer: false, breaks: false })
// 주소를 건드리지 않는다(기본은 한글 경로를 %XX 로 바꾼다). 위험한 주소(javascript:)는 그대로 거른다
parser.normalizeLink = (url) => url

type MarkdownToken = ReturnType<typeof parser.parse>[number]

const TASK_PREFIX = /^\[([ xX])\](?:[ \t]+|$)/u

const textOf = (token: MarkdownToken): string => token.content

function inlineNodes(tokens: readonly MarkdownToken[] | null): DocNode[] {
  const out: DocNode[] = []
  const active: DocMark[] = []
  const withMarks = (node: DocNode): DocNode => (active.length === 0 ? node : { ...node, marks: active.map((mark) => ({ ...mark })) })
  const push = (node: DocNode) => out.push(withMarks(node))
  for (const token of tokens ?? []) {
    switch (token.type) {
      case 'text':
        if (token.content !== '') push({ type: 'text', text: token.content })
        break
      case 'code_inline':
        out.push({ type: 'text', text: token.content, marks: [...active.map((mark) => ({ ...mark })), { type: 'code' }] })
        break
      case 'softbreak':
        push({ type: 'softBreak' })
        break
      case 'hardbreak':
        push({ type: 'hardBreak' })
        break
      case 'strong_open':
        active.push({ type: 'bold', attrs: { markup: token.markup === '__' ? '__' : '**' } })
        break
      case 'em_open':
        active.push({ type: 'italic', attrs: { markup: token.markup === '_' ? '_' : '*' } })
        break
      case 's_open':
        active.push({ type: 'strike' })
        break
      case 'link_open':
        active.push({
          type: 'link',
          attrs: { href: token.attrGet('href') ?? '', title: token.attrGet('title'), autolink: token.markup === 'autolink' },
        })
        break
      case 'strong_close':
      case 'em_close':
      case 's_close':
      case 'link_close':
        active.pop()
        break
      case 'image':
        push({ type: 'image', attrs: { src: token.attrGet('src') ?? '', alt: token.content, title: token.attrGet('title') } })
        break
      case 'html_inline':
        push({ type: 'htmlInline', attrs: { html: token.content } })
        break
      default:
        if (token.content !== '') push({ type: 'text', text: token.content })
    }
  }
  return out
}

function paragraphOf(inline: MarkdownToken | undefined): DocNode {
  const content = inlineNodes(inline?.children ?? null)
  return content.length === 0 ? { type: 'paragraph' } : { type: 'paragraph', content }
}

interface ListItemParse {
  readonly node: DocNode
  readonly loose: boolean
  /** 첫 문단 앞의 `[ ]` / `[x]` */
  readonly task: 'open' | 'done' | null
  readonly number: string
}

class BlockReader {
  index = 0
  constructor(private readonly tokens: readonly MarkdownToken[]) {}

  /** closeType 을 만날 때까지(그 토큰은 소비한다) 블록들을 읽는다 */
  blocks(closeType?: string): DocNode[] {
    const out: DocNode[] = []
    while (this.index < this.tokens.length) {
      const token = this.tokens[this.index]!
      if (token.type === closeType) {
        this.index += 1
        return out
      }
      const node = this.block(token)
      if (Array.isArray(node)) out.push(...node)
      else if (node !== null) out.push(node)
    }
    return out
  }

  private block(token: MarkdownToken): DocNode | DocNode[] | null {
    switch (token.type) {
      case 'paragraph_open': {
        const node = paragraphOf(this.tokens[this.index + 1])
        this.index += 3
        return node
      }
      case 'heading_open': {
        const level = Math.min(Math.max(Number(token.tag.slice(1)) || 1, 1), 6)
        const inline = this.tokens[this.index + 1]
        this.index += 3
        const content = inlineNodes(inline?.children ?? null)
        return content.length === 0 ? { type: 'heading', attrs: { level } } : { type: 'heading', attrs: { level }, content }
      }
      case 'blockquote_open': {
        this.index += 1
        const content = this.blocks('blockquote_close')
        return { type: 'blockquote', content: content.length === 0 ? [{ type: 'paragraph' }] : content }
      }
      case 'bullet_list_open':
      case 'ordered_list_open':
        return this.list(token)
      case 'fence':
      case 'code_block': {
        this.index += 1
        const body = textOf(token).replace(/\n$/u, '')
        const language = token.type === 'fence' ? token.info.trim() : ''
        const node: DocNode = { type: 'codeBlock', attrs: { language: language === '' ? null : language } }
        if (body !== '') node.content = [{ type: 'text', text: body }]
        return node
      }
      case 'hr':
        this.index += 1
        return { type: 'horizontalRule', attrs: { markup: token.markup === '' ? '---' : token.markup } }
      case 'html_block':
        this.index += 1
        return { type: 'htmlBlock', attrs: { html: textOf(token).replace(/\n+$/u, '') } }
      case 'table_open':
        return this.table()
      default:
        this.index += 1
        return null
    }
  }

  private list(open: MarkdownToken): DocNode | DocNode[] {
    const ordered = open.type === 'ordered_list_open'
    const closeType = ordered ? 'ordered_list_close' : 'bullet_list_close'
    this.index += 1
    const items: ListItemParse[] = []
    while (this.index < this.tokens.length && this.tokens[this.index]!.type !== closeType) {
      const token = this.tokens[this.index]!
      if (token.type !== 'list_item_open') {
        this.index += 1
        continue
      }
      items.push(this.listItem(token))
    }
    this.index += 1
    const loose = items.some((item) => item.loose)
    const allTasks = items.length > 0 && items.every((item) => item.task !== null)
    if (allTasks) {
      return {
        type: 'taskList',
        attrs: { tight: !loose, bullet: /^[-*+]$/u.test(open.markup) ? open.markup : '-' },
        content: items.map((item) => ({ ...item.node, type: 'taskItem', attrs: { checked: item.task === 'done' } })),
      }
    }
    const bullet = /^[-*+]$/u.test(open.markup) ? open.markup : '-'
    // 글머리 목록에 할 일이 섞여 있으면(읽기 화면은 할 일만 체크 상자로 그린다) 이어진 묶음별로 나눈다.
    // 저장할 때 같은 기호의 붙은 목록은 다시 한 목록으로 이어 쓴다(serializeBlocks)
    if (!ordered && items.some((item) => item.task !== null)) {
      const runs: DocNode[] = []
      for (const item of items) {
        const type = item.task === null ? 'bulletList' : 'taskList'
        const node = item.task === null ? item.node : { ...item.node, type: 'taskItem', attrs: { checked: item.task === 'done' } }
        const last = runs[runs.length - 1]
        if (last !== undefined && last.type === type) runs[runs.length - 1] = { ...last, content: [...(last.content ?? []), node] }
        else runs.push({ type, attrs: { tight: !loose, bullet }, content: [node] })
      }
      return runs
    }
    // 번호 목록 안의 할 일은 `[ ]` 글자를 그대로 둔다(원문대로)
    const content = items.map((item) => (item.task === null ? item.node : restoreTaskText(item.node, item.task)))
    if (ordered) {
      const start = Number(open.attrGet('start') ?? 1)
      const numbers = items.map((item) => item.number)
      const same = items.length > 1 && numbers.every((number) => number === numbers[0])
      return { type: 'orderedList', attrs: { start: Number.isFinite(start) ? start : 1, tight: !loose, delim: open.markup === ')' ? ')' : '.', same }, content }
    }
    return { type: 'bulletList', attrs: { tight: !loose, bullet }, content }
  }

  private listItem(open: MarkdownToken): ListItemParse {
    this.index += 1
    const startIndex = this.index
    let loose = false
    // 직접 딸린 문단이 하나라도 숨겨지지(hidden) 않았으면 느슨한 목록이다
    let depth = 0
    for (let i = startIndex; i < this.tokens.length; i += 1) {
      const token = this.tokens[i]!
      if (token.nesting === 1) depth += 1
      if (token.nesting === -1) {
        if (depth === 0) break
        depth -= 1
      }
      if (token.type === 'paragraph_open' && depth === 1 && !token.hidden) loose = true
    }
    const content = this.blocks('list_item_close')
    let task: 'open' | 'done' | null = null
    const first = content[0]
    const firstText = first?.type === 'paragraph' ? first.content?.[0] : undefined
    if (first !== undefined && firstText?.type === 'text' && (firstText.marks ?? []).length === 0) {
      const match = TASK_PREFIX.exec(firstText.text ?? '')
      if (match !== null) {
        task = match[1] === ' ' ? 'open' : 'done'
        const rest = (firstText.text ?? '').slice(match[0].length)
        const nextContent = [...(first.content ?? [])]
        if (rest === '') nextContent.shift()
        else nextContent[0] = { ...firstText, text: rest }
        content[0] = nextContent.length === 0 ? { type: 'paragraph' } : { ...first, content: nextContent }
      }
    }
    return { node: { type: 'listItem', content: content.length === 0 ? [{ type: 'paragraph' }] : content }, loose, task, number: open.info }
  }

  private table(): DocNode {
    this.index += 1
    const rows: DocNode[] = []
    let header = false
    let row: DocNode[] | null = null
    let align: string | null = null
    while (this.index < this.tokens.length) {
      const token = this.tokens[this.index]!
      this.index += 1
      if (token.type === 'table_close') break
      if (token.type === 'thead_open') header = true
      else if (token.type === 'thead_close') header = false
      else if (token.type === 'tr_open') row = []
      else if (token.type === 'tr_close') {
        if (row !== null) rows.push({ type: 'tableRow', content: row })
        row = null
      } else if (token.type === 'th_open' || token.type === 'td_open') {
        const style = String(token.attrGet('style') ?? '')
        align = /text-align:(left|right|center)/u.exec(style)?.[1] ?? null
        const inline = this.tokens[this.index]
        this.index += 2
        row?.push({ type: header ? 'tableHeader' : 'tableCell', attrs: { align }, content: [paragraphOf(inline)] })
      }
    }
    return { type: 'table', content: rows }
  }
}

/** 일부만 할 일인 목록 안의 항목: 떼어 낸 `[ ]`·`[x]` 를 글로 되돌린다 */
function restoreTaskText(item: DocNode, task: 'open' | 'done'): DocNode {
  const first = item.content?.[0]
  if (first === undefined || first.type !== 'paragraph') return item
  const prefix: DocNode = { type: 'text', text: task === 'open' ? '[ ] ' : '[x] ' }
  return { ...item, content: [{ ...first, content: [prefix, ...(first.content ?? [])] }, ...(item.content ?? []).slice(1)] }
}

/** Markdown 본문(앞머리 없는) → 편집기 문서. 참조 링크 정의(`[a]: url`)가 있으면 hasReferences */
export function markdownToDoc(body: string): { readonly doc: DocNode; readonly hasReferences: boolean } {
  const env: { references?: Record<string, unknown> } = {}
  const tokens = parser.parse(body.replace(/\r\n?/gu, '\n'), env as never)
  const content = new BlockReader(tokens).blocks()
  return {
    doc: { type: 'doc', content: content.length === 0 ? [{ type: 'paragraph' }] : content },
    hasReferences: Object.keys(env.references ?? {}).length > 0,
  }
}

// ───────────────────────── 문서 → Markdown ─────────────────────────

const PUNCTUATION = /[!-/:-@[-`{-~]/u
const isAlnum = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}]/u.test(char)

function count(text: string, char: string): number {
  let total = 0
  for (const c of text) if (c === char) total += 1
  return total
}

/** 글자 하나하나가 Markdown 기호로 읽히지 않게 필요한 것만 \ 로 막는다. inCell: 표 칸 안(| 도 막는다) */
export function escapeMarkdownText(text: string, inCell = false): string {
  const stars = count(text, '*')
  const underscores = count(text, '_')
  const tildes = count(text, '~')
  const ticks = count(text, '`')
  const hasClose = text.includes(']')
  let out = ''
  const chars = [...text]
  chars.forEach((char, index) => {
    const next = chars[index + 1]
    const prev = chars[index - 1]
    switch (char) {
      case '\\':
        out += next === undefined || PUNCTUATION.test(next) ? '\\\\' : char
        return
      case '*':
        out += stars >= 2 ? '\\*' : char
        return
      case '_':
        out += underscores >= 2 && (!isAlnum(prev) || !isAlnum(next)) ? '\\_' : char
        return
      case '~':
        out += tildes >= 2 && (next === '~' || prev === '~') ? '\\~' : char
        return
      case '`':
        out += ticks >= 2 ? '\\`' : char
        return
      case '[':
        out += hasClose ? '\\[' : char
        return
      case '<':
        out += next !== undefined && /[A-Za-z/!?]/u.test(next) ? '\\<' : char
        return
      case '&':
        out += /^#?\w+;/u.test(chars.slice(index + 1).join('')) ? '\\&' : char
        return
      case '|':
        out += inCell ? '\\|' : char
        return
      default:
        out += char
    }
  })
  return out
}

/** 줄 맨 앞에서 목록·제목·인용·구분선·코드 울타리로 읽힐 글자를 막는다 */
function escapeLineStarts(text: string): string {
  return text.split('\n').map((line) => line
    .replace(/^(#{1,6})(?=\s|$)/u, '\\$1')
    .replace(/^>/u, '\\>')
    .replace(/^([-+*])(?=\s|$)/u, '\\$1')
    .replace(/^(\d+)([.)])(?=\s|$)/u, '$1\\$2')
    .replace(/^(`{3,}|~{3,})/u, (match) => `\\${match}`)
    .replace(/^([-*_])(\s*\1){2,}\s*$/u, (match) => `\\${match}`)
    .replace(/^=+\s*$/u, (match) => `\\${match}`)).join('\n')
}

function codeSpan(text: string): string {
  const runs = text.match(/`+/gu) ?? []
  const fence = '`'.repeat(Math.max(0, ...runs.map((run) => run.length)) + 1)
  const pad = /^`|`$/u.test(text) || (/^ .* $/u.test(text) && text.trim() !== '') ? ' ' : ''
  return fence + pad + text + pad + fence
}

/** 링크·그림 주소: 빈칸·괄호가 맞지 않으면 <> 로 감싼다 */
function destination(url: string): string {
  if (url === '') return '<>'
  let depth = 0
  let balanced = true
  for (const char of url) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (depth < 0) balanced = false
  }
  if (depth !== 0) balanced = false
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f<>]/u.test(url) || !balanced) return `<${url.replace(/[<>]/gu, '\\$&')}>`
  return url
}

const titlePart = (title: unknown): string => (typeof title === 'string' && title !== '' ? ` "${title.replace(/["\\]/gu, '\\$&')}"` : '')

const sameMark = (a: DocMark, b: DocMark): boolean => a.type === b.type && JSON.stringify(a.attrs ?? {}) === JSON.stringify(b.attrs ?? {})

function markDelimiters(mark: DocMark): readonly [string, string] {
  const attrs = mark.attrs ?? {}
  switch (mark.type) {
    case 'bold': { const d = attrs.markup === '__' ? '__' : '**'; return [d, d] }
    case 'italic': { const d = attrs.markup === '_' ? '_' : '*'; return [d, d] }
    case 'strike': return ['~~', '~~']
    case 'link':
      if (attrs.autolink === true) return ['<', '>']
      return ['[', `](${destination(String(attrs.href ?? ''))}${titlePart(attrs.title)})`]
    default: return ['', '']
  }
}

/** 문단 같은 칸의 인라인 노드들 → Markdown. inCell 이면 줄바꿈은 <br> 로 쓴다 */
function serializeInline(nodes: readonly DocNode[] | undefined, inCell = false): string {
  let out = ''
  const active: DocMark[] = []
  const list = nodes ?? []
  const closeFrom = (from: number) => {
    while (active.length > from) out += markDelimiters(active.pop()!)[1]
  }
  list.forEach((node, index) => {
    let marks = (node.marks ?? []).filter((mark) => mark.type !== 'code' || node.type === 'text')
    const code = marks.find((mark) => mark.type === 'code')
    if (code !== undefined) marks = marks.filter((mark) => mark.type !== 'code')
    let text = node.type === 'text' ? node.text ?? '' : null
    let lead = ''
    let trail = ''
    if (text !== null && marks.length > 0) {
      const match = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text)!
      lead = match[1]!
      text = match[2]!
      trail = match[3]!
      if (text === '') {
        text = lead + trail
        lead = ''
        trail = ''
        marks = []
      }
    }
    let keep = 0
    while (keep < active.length && marks.some((mark) => sameMark(mark, active[keep]!))) keep += 1
    closeFrom(keep)
    out += lead
    for (const mark of marks) {
      if (active.some((open) => sameMark(open, mark))) continue
      active.push(mark)
      out += markDelimiters(mark)[0]
    }
    if (text !== null) {
      const autolink = marks.some((mark) => mark.type === 'link' && mark.attrs?.autolink === true)
      out += code !== undefined ? codeSpan(text) : autolink ? text : escapeMarkdownText(text, inCell)
    } else if (node.type === 'softBreak') {
      out += inCell ? ' ' : '\n'
    } else if (node.type === 'hardBreak') {
      out += inCell ? '<br>' : '\\\n'
    } else if (node.type === 'image') {
      const attrs = node.attrs ?? {}
      const alt = String(attrs.alt ?? '').replace(/[[\]]/gu, '\\$&')
      out += `![${alt}](${destination(String(attrs.src ?? ''))}${titlePart(attrs.title)})`
    } else if (node.type === 'htmlInline') {
      out += String(node.attrs?.html ?? '')
    }
    const nextMarks = list[index + 1]?.marks ?? []
    let stay = 0
    while (stay < active.length && nextMarks.some((mark) => sameMark(mark, active[stay]!))) stay += 1
    closeFrom(stay)
    out += trail
  })
  closeFrom(0)
  return out
}

function indentLines(text: string, pad: string): string {
  return text.split('\n').map((line, index) => (index > 0 && line !== '' ? pad + line : line)).join('\n')
}

function listItemBody(item: DocNode, tight: boolean): string {
  let body = ''
  for (const child of item.content ?? []) {
    const text = serializeBlock(child)
    if (text === '') continue
    if (body === '') body = text
    else body += (tight && child.type !== 'paragraph' ? '\n' : '\n\n') + text
  }
  return body
}

function serializeList(node: DocNode): string {
  const attrs = node.attrs ?? {}
  const tight = attrs.tight !== false
  const items = node.content ?? []
  const rendered = items.map((item, index) => {
    let marker: string
    if (node.type === 'orderedList') {
      const start = Number(attrs.start ?? 1) || 1
      marker = `${attrs.same === true ? start : start + index}${attrs.delim === ')' ? ')' : '.'} `
    } else {
      marker = `${typeof attrs.bullet === 'string' ? attrs.bullet : '-'} `
    }
    let body = listItemBody(item, tight)
    if (node.type === 'taskList') body = `[${item.attrs?.checked === true ? 'x' : ' '}] ${body}`
    return marker + indentLines(body, ' '.repeat(marker.length))
  })
  return rendered.join(tight ? '\n' : '\n\n')
}

function cellText(cell: DocNode): string {
  return (cell.content ?? []).map((paragraph) => serializeInline(paragraph.content, true)).filter((text) => text !== '').join('<br>')
}

function serializeTable(node: DocNode): string {
  const rows = (node.content ?? []).map((row) => row.content ?? [])
  if (rows.length === 0) return ''
  const columns = Math.max(...rows.map((row) => row.length))
  const aligns = Array.from({ length: columns }, (_, column) => rows[0]?.[column]?.attrs?.align ?? null)
  const line = (cells: readonly DocNode[]) => `| ${Array.from({ length: columns }, (_, column) => (cells[column] === undefined ? '' : cellText(cells[column]!))).join(' | ')} |`
  const delimiter = `| ${aligns.map((align) => (align === 'left' ? ':---' : align === 'right' ? '---:' : align === 'center' ? ':---:' : '---')).join(' | ')} |`
  return [line(rows[0]!), delimiter, ...rows.slice(1).map(line)].join('\n')
}

function serializeBlock(node: DocNode): string {
  const attrs = node.attrs ?? {}
  switch (node.type) {
    case 'paragraph':
      return escapeLineStarts(serializeInline(node.content))
    case 'heading': {
      const text = serializeInline(node.content)
      return `${'#'.repeat(Math.min(Math.max(Number(attrs.level) || 1, 1), 6))}${text === '' ? '' : ` ${text}`}`
    }
    case 'blockquote':
      return serializeBlocks(node.content).split('\n').map((line) => (line === '' ? '>' : `> ${line}`)).join('\n')
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return serializeList(node)
    case 'codeBlock': {
      const text = (node.content ?? []).map((part) => part.text ?? '').join('')
      const longest = Math.max(0, ...(text.match(/`{3,}/gu) ?? []).map((run) => run.length))
      const fence = '`'.repeat(Math.max(3, longest + 1))
      return `${fence}${typeof attrs.language === 'string' ? attrs.language : ''}\n${text}${text === '' ? '' : '\n'}${fence}`
    }
    case 'horizontalRule':
      return typeof attrs.markup === 'string' && /^(?:-{3,}|\*{3,}|_{3,})$/u.test(attrs.markup) ? attrs.markup : '---'
    case 'table':
      return serializeTable(node)
    case 'htmlBlock':
      return String(attrs.html ?? '')
    default:
      // 모르는 블록은 안의 글만 살린다
      return serializeBlocks(node.content)
  }
}

/** 같은 기호의 글머리 목록·할 일 목록이 붙어 있으면 Markdown 에서는 한 목록이다(빈 줄로 떼어도 하나로 읽힌다) */
const isBulletLike = (node: DocNode | undefined) => node !== undefined && (node.type === 'bulletList' || node.type === 'taskList')
const bulletOf = (node: DocNode) => (typeof node.attrs?.bullet === 'string' ? node.attrs.bullet : '-')

function serializeBlocks(nodes: readonly DocNode[] | undefined): string {
  let out = ''
  let previous: DocNode | undefined
  for (const node of nodes ?? []) {
    const text = serializeBlock(node)
    if (text === '') continue
    if (out !== '') {
      const joined = isBulletLike(previous) && isBulletLike(node) && bulletOf(previous!) === bulletOf(node) && previous!.attrs?.tight !== false && node.attrs?.tight !== false
      out += joined ? '\n' : '\n\n'
    }
    out += text
    previous = node
  }
  return out
}

/** 편집기 문서 → Markdown 본문(끝에 줄바꿈 하나). 빈 문서는 빈 글 */
export function docToMarkdown(doc: DocNode): string {
  const text = serializeBlocks(doc.content)
  return text === '' ? '' : `${text}\n`
}

// ───────────────────────── 파일 단위 ─────────────────────────

export interface EditableMarkdown {
  /** 맨 앞의 YAML 앞머리(원문 그대로, 없으면 빈 글) */
  readonly front: string
  readonly doc: DocNode
  /** 파일의 줄바꿈 */
  readonly eol: '\n' | '\r\n'
  readonly hasReferences: boolean
}

/** 파일 글 → 편집용으로 나눈다 */
export function openForEditing(source: string): EditableMarkdown {
  const eol = /\r\n/u.test(source) ? '\r\n' : '\n'
  const split = splitFrontMatter(source)
  // 앞머리 뒤의 빈 줄은 앞머리 쪽에 붙여 둔다(저장할 때 그대로 돌려준다)
  const gap = split.front === '' ? '' : (/^(?:[ \t]*\r?\n)*/u.exec(split.body)?.[0] ?? '')
  const { doc, hasReferences } = markdownToDoc(split.body.slice(gap.length))
  return { front: split.front + gap, doc, eol, hasReferences }
}

/** 편집한 문서를 파일 글로 합친다: 앞머리는 그대로 붙이고, 줄바꿈은 원래 파일의 것을 쓴다 */
export function composeMarkdown(front: string, doc: DocNode, eol: '\n' | '\r\n'): string {
  const body = docToMarkdown(doc)
  return front + (eol === '\r\n' ? body.replace(/\n/gu, '\r\n') : body)
}

/** 줄 끝 공백·끝의 빈 줄·줄바꿈 종류·맨 앞 BOM 의 차이를 없앤 글(모양이 달라졌는지 견줄 때) */
export function normalizeForCompare(text: string): string {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').replace(/[ \t]+$/gmu, '').replace(/\n+$/u, '')
}

/**
 * 고치지 않고 「편집」으로 읽어 다시 쓰면 글이 달라지는가(줄 끝 공백·끝의 빈 줄은 따지지 않는다).
 * true 면 저장할 때 일부 Markdown 의 모양이 바뀐다.
 */
export function roundTripChanges(source: string): boolean {
  const opened = openForEditing(source)
  return opened.hasReferences || normalizeForCompare(composeMarkdown(opened.front, opened.doc, opened.eol)) !== normalizeForCompare(source)
}
