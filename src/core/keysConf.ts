/**
 * `.iwae/keys.conf`(설계 8.3): tmux 문법의 접두키 설정.
 *
 *   # 주석
 *   set prefix C-b            (C-Space · C-b · C-a · C-<글자>)
 *   bind-key v split-window -h
 *   bind-key Left select-pane -L
 *   unbind-key x
 *
 * `bind-key <키> <명령줄>` 은 접두키 다음 키에 명령을 건다(키 이름: 글자 · 숫자 · 기호 · Space · Left/Right/Up/Down).
 * `unbind-key <키>` 는 그 키를 푼다. 줄 안의 오류는 그 줄만 건너뛰고 알려 준다. DOM 을 모르는 순수 함수만 둔다.
 */

import { t } from '../i18n'

export interface KeysConf {
  /** 접두키 다음 키 열쇠 → 명령줄(빈 글자는 푼 키). prefixKeys.ts 의 prefixBindingFor 가 읽는다 */
  readonly bindings: Readonly<Record<string, string>>
  /** 접두키(등록부의 조합 글자: `Ctrl+B`). 없으면 설정을 건드리지 않는다 */
  readonly prefix: string | null
  /** 건너뛴 줄의 이유(줄 번호 포함) */
  readonly errors: readonly string[]
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  space: ' ', left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  enter: 'Enter', escape: 'Escape', esc: 'Escape', tab: 'Tab',
}

/** tmux 키 이름 → 접두키 표의 열쇠(`Left` → `ArrowLeft`). 모르면 null */
export function keyTokenOf(name: string): string | null {
  const named = KEY_NAMES[name.toLowerCase()]
  if (named !== undefined) return named
  return [...name].length === 1 ? name : null
}

/** `C-b` · `C-Space` → `Ctrl+B` · `Ctrl+Space`. 모르면 null */
export function prefixComboOf(word: string): string | null {
  const match = /^(?:C|Ctrl)-(.+)$/iu.exec(word.trim())
  if (match === null) return null
  const key = match[1]!
  if (key.toLowerCase() === 'space') return 'Ctrl+Space'
  return /^[a-z]$/iu.test(key) ? `Ctrl+${key.toUpperCase()}` : null
}

/** 따옴표('"')를 지키며 낱말로 자른다(주석 `#` 는 따옴표 밖에서만) */
interface Word { readonly text: string; readonly quoted: boolean }

function words(line: string): Word[] {
  const out: Word[] = []
  let token = ''
  let started = false
  let quotedAny = false
  let quote: '"' | "'" | null = null
  for (const char of line) {
    if (quote !== null) {
      if (char === quote) quote = null
      else token += char
      continue
    }
    if (char === '"' || char === "'") { quote = char; started = true; quotedAny = true; continue }
    if (char === '#' && !started) break
    if (/\s/u.test(char)) {
      if (started) out.push({ text: token, quoted: quotedAny })
      token = ''
      started = false
      quotedAny = false
      continue
    }
    token += char
    started = true
  }
  if (started) out.push({ text: token, quoted: quotedAny })
  return out
}

/** 묶음(binding)에 쓸 한 낱말: 비었거나 공백 · 따옴표 · ; · \ 가 있으면 다시 따옴표로 감싼다(명령 줄 파서가 한 낱말로 읽는다) */
function requote(word: string): string {
  if (word !== '' && !/[\s"';\\]/u.test(word)) return word
  return word.includes('"') && !word.includes("'") ? `'${word}'` : `"${word}"`
}

/** 따옴표 밖의 `\;` 는 tmux 처럼 명령을 잇는다(`;`). 나머지 낱말은 따옴표를 되살려 한 줄로 잇는다 */
function bindingLine(line: readonly Word[]): string {
  return line.map((word) => (!word.quoted && (word.text === ';' || word.text === '\\;') ? ';' : requote(word.text))).join(' ')
}

export function parseKeysConf(text: string): KeysConf {
  const bindings: Record<string, string> = {}
  let prefix: string | null = null
  const errors: string[] = []
  text.split(/\r?\n/u).forEach((raw, index) => {
    const wordList = words(raw)
    const parts = wordList.map((word) => word.text)
    if (parts.length === 0) return
    const [command, ...rest] = parts as [string, ...string[]]
    const where = `${index + 1}`
    if (command === 'bind-key' || command === 'bind') {
      // -T table / -n 같은 tmux 옵션은 받지 않는다(접두키 표 하나뿐이다)
      const [keyName] = rest
      const line = wordList.slice(2)
      const token = keyName === undefined ? null : keyTokenOf(keyName)
      if (token === null || line.length === 0) { errors.push(t('{line}번 줄: bind-key <키> <명령>', { line: where })); return }
      bindings[token] = bindingLine(line)
    } else if (command === 'unbind-key' || command === 'unbind') {
      const token = rest[0] === undefined ? null : keyTokenOf(rest[0])
      if (token === null) { errors.push(t('{line}번 줄: unbind-key <키>', { line: where })); return }
      bindings[token] = ''
    } else if (command === 'set' || command === 'set-option' || command === 'set-window-option') {
      const flagless = rest.filter((word) => !word.startsWith('-'))
      const rule = t('{line}번 줄: set은 set prefix C-b, C-Space, C-<글자>만 쓸 수 있습니다', { line: where })
      if (flagless[0] !== 'prefix') { errors.push(rule); return }
      const combo = flagless[1] === undefined ? null : prefixComboOf(flagless[1])
      if (combo === null) { errors.push(rule); return }
      prefix = combo
    } else {
      errors.push(t('{line}번 줄: 모르는 설정 {command}', { line: where, command }))
    }
  })
  return { bindings, prefix, errors }
}
