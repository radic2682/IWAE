/**
 * 원문 글 칸(textarea)의 편집 계산. 글과 고른 범위를 받아 새 글과 새 범위를 돌려주는 순수한 함수들이다.
 * 서식 단추 · 단축키(굵게 · 목록 …)와 Enter(목록 이어 쓰기) · Tab(들여쓰기)이 쓴다.
 */

export interface TextState {
  readonly text: string
  /** 고른 범위(커서는 start === end) */
  readonly start: number
  readonly end: number
}

export type SourceFormat =
  | 'bold' | 'italic' | 'strike' | 'code' | 'link'
  | 'bullet' | 'number' | 'task' | 'quote'
  | 'codeBlock' | 'table' | 'image' | 'rule'
  | 'paragraph' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'

const WRAPPERS: Readonly<Record<'bold' | 'italic' | 'strike' | 'code', string>> = { bold: '**', italic: '*', strike: '~~', code: '`' }

function lineStartOf(text: string, index: number): number {
  return text.lastIndexOf('\n', index - 1) + 1
}

function lineEndOf(text: string, index: number): number {
  const end = text.indexOf('\n', index)
  return end === -1 ? text.length : end
}

/** 고른 범위가 걸친 줄들의 처음·끝(끝은 줄바꿈 앞). 끝이 줄 맨 앞이면 그 줄은 넣지 않는다 */
function selectedLines(state: TextState): { from: number; to: number } {
  const from = lineStartOf(state.text, state.start)
  const endAnchor = state.end > state.start && state.text[state.end - 1] === '\n' ? state.end - 1 : state.end
  return { from, to: lineEndOf(state.text, endAnchor) }
}

function splice(text: string, from: number, to: number, insert: string): string {
  return text.slice(0, from) + insert + text.slice(to)
}

/** 고른 글을 기호로 감싼다(이미 감싸져 있으면 벗긴다). 고른 글이 없으면 자리 글을 넣고 그것을 고른다 */
function wrap(state: TextState, marker: string, placeholder = ''): TextState {
  const { text, start, end } = state
  const length = marker.length
  // 이미 감싸져 있다: 고른 글 바로 앞뒤에 기호가 있다. 기울임(*)이 굵게(**)의 일부면 감싼 것이 아니다
  const before = text.slice(start - length, start)
  const after = text.slice(end, end + length)
  const longer = marker === '*' && (text[start - 2] === '*' || text[end + 1] === '*')
  if (start !== end && before === marker && after === marker && !longer) {
    return { text: text.slice(0, start - length) + text.slice(start, end) + text.slice(end + length), start: start - length, end: end - length }
  }
  // 고른 글이 기호까지 포함해 고른 것이다
  const selected = text.slice(start, end)
  if (selected.length >= length * 2 && selected.startsWith(marker) && selected.endsWith(marker) && !(marker === '*' && selected.startsWith('**'))) {
    const inner = selected.slice(length, selected.length - length)
    return { text: splice(text, start, end, inner), start, end: start + inner.length }
  }
  if (start === end) {
    const insert = marker + placeholder + marker
    return { text: splice(text, start, end, insert), start: start + length, end: start + length + placeholder.length }
  }
  return { text: splice(text, start, end, marker + selected + marker), start: start + length, end: end + length }
}

const LIST_PREFIX = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> )/u

/** 줄마다 앞에 붙이는 기호를 켜고 끈다. 모든 줄에 이미 있으면 떼고, 아니면 다른 기호를 바꿔 붙인다 */
function toggleLinePrefix(state: TextState, prefixOf: (index: number) => string, matches: RegExp, replaceOther: boolean): TextState {
  const { from, to } = selectedLines(state)
  const lines = state.text.slice(from, to).split('\n')
  const allHave = lines.every((line) => line.trim() === '' || matches.test(line))
  const next = lines.map((line, index) => {
    if (line.trim() === '' && lines.length > 1) return line
    const indentMatch = /^\s*/u.exec(line)![0]
    if (allHave) return line.replace(matches, (_all, indent: string) => indent)
    const body = replaceOther ? line.replace(LIST_PREFIX, (_all, indent: string) => indent) : line
    return `${indentMatch}${prefixOf(index)}${body.slice(indentMatch.length)}`
  })
  const replaced = next.join('\n')
  const delta = replaced.length - (to - from)
  return {
    text: splice(state.text, from, to, replaced),
    start: state.start === state.end ? Math.max(from, state.start + (replaced.length - (to - from))) : from,
    end: state.start === state.end ? Math.max(from, state.end + delta) : to + delta,
  }
}

function heading(state: TextState, level: number): TextState {
  const { from, to } = selectedLines(state)
  const lines = state.text.slice(from, to).split('\n')
  const marker = level === 0 ? '' : `${'#'.repeat(level)} `
  const sameAlready = level > 0 && lines.every((line) => line.startsWith(marker) && !line.startsWith(`${marker}#`))
  const next = lines.map((line) => {
    const body = line.replace(/^#{1,6}[ \t]+/u, '')
    return sameAlready || level === 0 ? body : `${marker}${body}`
  }).join('\n')
  const delta = next.length - (to - from)
  return { text: splice(state.text, from, to, next), start: Math.min(state.start, from + next.length), end: Math.max(state.end + delta, from) }
}

function insertBlock(state: TextState, block: string, cursor: { from: number; to: number }): TextState {
  const { text, start, end } = state
  // 앞뒤로 빈 줄 하나씩을 두고 넣는다
  const before = text.slice(0, start)
  const after = text.slice(end)
  const lead = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const trail = after === '' || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const insertAt = start + lead.length
  return { text: before + lead + block + trail + after, start: insertAt + cursor.from, end: insertAt + cursor.to }
}

/** 고른 자리가 코드 울타리 안(울타리 줄 포함)이면 울타리 두 줄을 뺀 글. 아니면 null */
function removeFence(state: TextState): TextState | null {
  const { text, start, end } = state
  let open: { readonly from: number; readonly body: number; readonly mark: string } | null = null
  let from = 0
  for (const line of text.split('\n')) {
    const next = from + line.length + 1
    if (open === null) {
      const mark = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1]
      if (mark !== undefined) open = { from, body: next, mark }
    } else {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t\r]*$/u.exec(line)?.[1]
      if (closing !== undefined && closing[0] === open.mark[0] && closing.length >= open.mark.length) {
        if (start >= open.from && end <= from + line.length) {
          // 안쪽 글(끝 줄바꿈은 닫는 울타리와 함께 뺀다)
          const inner = text.slice(open.body, Math.max(open.body, from - 1))
          const at = (index: number) => open!.from + Math.min(Math.max(index - open!.body, 0), inner.length)
          return { text: text.slice(0, open.from) + inner + text.slice(from + line.length), start: at(start), end: at(end) }
        }
        open = null
      }
    }
    from = next
  }
  return null
}

/** 서식 단추 · 단축키 하나를 글에 적용한다. link 는 주소를 모르면 `[글](주소)` 에서 주소 자리를 고른다 */
export function applySourceFormat(state: TextState, format: SourceFormat, options: { readonly url?: string; readonly imagePath?: string; readonly alt?: string } = {}): TextState {
  switch (format) {
    case 'bold':
    case 'italic':
    case 'strike':
    case 'code':
      return wrap(state, WRAPPERS[format])
    case 'link': {
      const { text, start, end } = state
      const label = text.slice(start, end)
      const url = options.url ?? ''
      const insert = `[${label}](${url})`
      // 고른 글이 있으면 주소 자리, 없으면 글 자리를 고른다
      const urlStart = start + 1 + label.length + 2
      return { text: splice(text, start, end, insert), start: label === '' ? start + 1 : urlStart, end: label === '' ? start + 1 : urlStart + url.length }
    }
    case 'bullet':
      return toggleLinePrefix(state, () => '- ', /^(\s*)- (?!\[[ xX]\] )/u, true)
    case 'number':
      return toggleLinePrefix(state, (index) => `${index + 1}. `, /^(\s*)\d+[.)] /u, true)
    case 'task':
      return toggleLinePrefix(state, () => '- [ ] ', /^(\s*)[-*+] \[[ xX]\] /u, true)
    case 'quote':
      return toggleLinePrefix(state, () => '> ', /^(\s*)> ?/u, false)
    case 'paragraph':
      return heading(state, 0)
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
      return heading(state, Number(format.slice(1)))
    case 'codeBlock': {
      const unfenced = removeFence(state)
      if (unfenced !== null) return unfenced
      const selected = state.text.slice(state.start, state.end)
      if (selected === '') return insertBlock(state, '```\n\n```', { from: 4, to: 4 })
      return insertBlock({ ...state }, `\`\`\`\n${selected}\n\`\`\``, { from: 4, to: 4 + selected.length })
    }
    case 'table':
      return insertBlock(state, '|  |  |\n| --- | --- |\n|  |  |', { from: 2, to: 2 })
    case 'rule':
      return insertBlock(state, '---', { from: 3, to: 3 })
    case 'image': {
      const path = options.imagePath ?? ''
      const alt = options.alt ?? state.text.slice(state.start, state.end)
      const insert = `![${alt}](${path})`
      return { text: splice(state.text, state.start, state.end, insert), start: state.start + 2 + alt.length + 2, end: state.start + 2 + alt.length + 2 + path.length }
    }
  }
}

/** 지금 커서 줄이 이 서식(제목 · 목록 · 인용)인가: 서식 줄의 눌림 표시용 */
export function lineFormatAt(text: string, index: number): { readonly block: SourceFormat | null; readonly list: 'bullet' | 'number' | 'task' | 'quote' | null } {
  const line = text.slice(lineStartOf(text, index), lineEndOf(text, index))
  const headingMatch = /^(#{1,6})[ \t]+/u.exec(line)
  const block = headingMatch === null ? null : (`h${headingMatch[1]!.length}` as SourceFormat)
  const list = /^\s*[-*+] \[[ xX]\] /u.test(line) ? 'task' : /^\s*[-*+] /u.test(line) ? 'bullet' : /^\s*\d+[.)] /u.test(line) ? 'number' : /^\s*> ?/u.test(line) ? 'quote' : null
  return { block, list }
}

const CONTINUE = /^(\s*)(?:(\d+)([.)]) |([-*+]) (\[[ xX]\] )?|(>) ?)/u

/**
 * Enter: 목록 · 인용 줄이면 다음 줄에도 같은 기호를 붙인다(번호는 하나 올리고, 할 일은 빈 칸으로). 내용이 빈 기호 줄에서 치면
 * 기호를 지우고 목록을 끝낸다. 이어 쓸 것이 아니면 null(브라우저가 줄바꿈).
 */
export function continueListOnEnter(state: TextState): TextState | null {
  if (state.start !== state.end) return null
  const { text, start } = state
  const from = lineStartOf(text, start)
  const line = text.slice(from, lineEndOf(text, start))
  const match = CONTINUE.exec(line)
  if (match === null) return null
  const marker = match[0]
  // 커서가 기호 안에 있으면 이어 쓰지 않는다
  if (start - from < marker.length) return null
  const rest = line.slice(marker.length)
  if (rest.trim() === '' && text.slice(start, lineEndOf(text, start)).trim() === '') {
    // 빈 기호 줄: 기호를 지워 목록을 끝낸다
    const next = splice(text, from, from + line.length, match[1] ?? '')
    const caret = from + (match[1] ?? '').length
    return { text: next, start: caret, end: caret }
  }
  let nextMarker: string
  if (match[2] !== undefined) nextMarker = `${match[1] ?? ''}${Number(match[2]) + 1}${match[3]} `
  else if (match[4] !== undefined) nextMarker = `${match[1] ?? ''}${match[4]} ${match[5] === undefined ? '' : '[ ] '}`
  else nextMarker = `${match[1] ?? ''}> `
  const insert = `\n${nextMarker}`
  return { text: splice(text, start, start, insert), start: start + insert.length, end: start + insert.length }
}

const INDENT = '  '

/** Tab · Shift+Tab: 고른 줄들을 두 칸씩 들여쓰거나 내어쓴다. 고른 곳이 없으면 커서에 두 칸을 넣는다 */
export function indentOnTab(state: TextState, outdent: boolean): TextState {
  const { text, start, end } = state
  if (start === end && !outdent) {
    // 목록 줄이면 줄 전체를 들여쓴다(하위 목록), 아니면 커서에 두 칸
    const from = lineStartOf(text, start)
    if (LIST_PREFIX.test(text.slice(from, lineEndOf(text, start)))) return indentLines(state, false)
    return { text: splice(text, start, end, INDENT), start: start + INDENT.length, end: start + INDENT.length }
  }
  if (start !== end && !text.slice(start, end).includes('\n') && !outdent) return { text: splice(text, start, end, INDENT), start: start + INDENT.length, end: start + INDENT.length }
  return indentLines(state, outdent)
}

function indentLines(state: TextState, outdent: boolean): TextState {
  const { from, to } = selectedLines(state)
  const lines = state.text.slice(from, to).split('\n')
  let firstDelta = 0
  let total = 0
  const next = lines.map((line, index) => {
    let changed: string
    if (outdent) {
      const strip = /^(?: {1,2}|\t)/u.exec(line)?.[0] ?? ''
      changed = line.slice(strip.length)
    } else {
      changed = line === '' ? line : INDENT + line
    }
    const delta = changed.length - line.length
    if (index === 0) firstDelta = delta
    total += delta
    return changed
  })
  return {
    text: splice(state.text, from, to, next.join('\n')),
    start: Math.max(from, state.start + firstDelta),
    end: Math.max(from, state.end + total),
  }
}

/** 고른 자리에 글(붙여넣은 그림 링크 등)을 넣는다 */
export function insertAtSelection(state: TextState, snippet: string): TextState {
  return { text: splice(state.text, state.start, state.end, snippet), start: state.start + snippet.length, end: state.start + snippet.length }
}
