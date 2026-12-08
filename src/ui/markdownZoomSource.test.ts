import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, 'whale-theme.css'), 'utf8').split(String.fromCharCode(13)).join('')

describe('Markdown 배율', () => {
  it('확대해도 글이 칸 밖으로 넘치지 않는다(넘치면 종이 배경이 글과 어긋난다)', () => {
    // 폭을 정한 그림(<img width="900">)·긴 주소·넓은 표가 있는 문서를 키우면 글이 어두운 바탕에 묻히던 문제(2026-12-08)
    expect(css).toContain('max-width: min(708px, 100%);')
    expect(css).toContain('overflow-x: hidden;')
    expect(css).toContain('overflow-wrap: break-word;')
  })

  it('표 칸의 한글은 낱말 단위로 줄을 바꾼다(한 글자씩 세로로 쪼개지지 않는다)', () => {
    expect(css).toContain('.pane-doc .markdown-pane :is(th, td) { word-break: keep-all; }')
  })
})
