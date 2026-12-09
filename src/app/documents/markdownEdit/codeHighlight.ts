import { createLowlight } from 'lowlight'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import markdown from 'highlight.js/lib/languages/markdown'
import powershell from 'highlight.js/lib/languages/powershell'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

/**
 * 코드 블록의 글자 색칠. 언어는 골라 둔 열여섯 가지만 싣는다(번들 크기).
 * 울타리의 정보 문자열(```ts)은 한 글자도 바꾸지 않고 지닌다 — 색칠할 때만 첫 낱말을 별명 표로 풀어 쓴다.
 */
export interface CodeLanguage {
  /** 울타리에 쓰는 이름(고르개가 새로 적는 값) */
  readonly id: string
  /** 고르개에 보이는 이름 */
  readonly label: string
}

export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  { id: 'js', label: 'JavaScript' },
  { id: 'ts', label: 'TypeScript' },
  { id: 'json', label: 'JSON' },
  { id: 'bash', label: 'Bash' },
  { id: 'powershell', label: 'PowerShell' },
  { id: 'python', label: 'Python' },
  { id: 'rust', label: 'Rust' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'sql', label: 'SQL' },
  { id: 'yaml', label: 'YAML' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'java', label: 'Java' },
  { id: 'go', label: 'Go' },
]

/** 울타리에서 흔히 쓰는 이름 → highlight.js 언어 이름 */
const ALIASES: Readonly<Record<string, string>> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', javascript: 'javascript',
  ts: 'typescript', tsx: 'typescript', typescript: 'typescript',
  json: 'json', jsonc: 'json',
  sh: 'bash', shell: 'bash', zsh: 'bash', bash: 'bash', console: 'bash',
  ps1: 'powershell', ps: 'powershell', pwsh: 'powershell', powershell: 'powershell',
  py: 'python', python: 'python',
  rs: 'rust', rust: 'rust',
  html: 'xml', xml: 'xml', svg: 'xml', htm: 'xml',
  css: 'css',
  md: 'markdown', markdown: 'markdown',
  sql: 'sql',
  yml: 'yaml', yaml: 'yaml',
  c: 'c', h: 'c',
  cpp: 'cpp', 'c++': 'cpp', cc: 'cpp', hpp: 'cpp', cxx: 'cpp',
  java: 'java',
  go: 'go', golang: 'go',
}

/** 정보 문자열(`ts title="a"`)에서 색칠에 쓸 언어 이름. 모르는 언어면 null */
export function highlightLanguageOf(info: string | null | undefined): string | null {
  const word = (info ?? '').trim().split(/[\s{]/u)[0]?.toLowerCase() ?? ''
  return ALIASES[word] ?? null
}

/** 고르개에서 지금 값에 해당하는 항목 id(정보 문자열의 첫 낱말이 별명이면 대표 이름으로). 없으면 null */
export function pickerValueOf(info: string | null | undefined): string | null {
  const trimmed = (info ?? '').trim()
  if (trimmed === '') return ''
  if (CODE_LANGUAGES.some((language) => language.id === trimmed)) return trimmed
  return null
}

const core = createLowlight({ bash, c, cpp, css, go, java, javascript, json, markdown, powershell, python, rust, sql, typescript, xml, yaml })
const EMPTY = { type: 'root', children: [] }

/**
 * Tiptap 의 lowlight 확장이 부르는 겉모양. 언어가 없거나 모르면 자동으로 알아맞히지 않고 색칠을 하지 않는다
 * (아무 글이나 엉뚱한 색이 들지 않게). 정보 문자열은 첫 낱말만 본다.
 */
export const codeLowlight = {
  highlight: (info: string, code: string) => {
    const language = highlightLanguageOf(info)
    return language === null ? EMPTY : core.highlight(language, code)
  },
  highlightAuto: () => EMPTY,
  listLanguages: () => [] as string[],
  registered: (info: string) => highlightLanguageOf(info) !== null,
}
