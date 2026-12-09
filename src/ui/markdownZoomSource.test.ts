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

  it('읽기 화면의 종이는 폭이 고정이다: 글 칸 708px, 종이 배경도 배율대로, 가로로 굴러가고, 편집 화면은 건드리지 않는다', () => {
    expect(css).toContain('--md-paper-w: calc(820px * var(--md-zoom, 1));\n  /* 종이 양옆')
    expect(css).toContain('padding-inline: calc(24px + (56px + var(--md-margin-w, 0px)) * var(--md-zoom, 1));')
    expect(css).toMatch(/\[data-markdown-pane\] > \.markdown-pane > \* \{\s*width: 708px;\s*max-width: none;/)
    expect(css).toContain('> .markdown-pane > table { display: block; }')
    expect(css).toContain('.pane-doc .markdown-scrollbar-x { top: auto;')
  })

  it('위쪽 여백은 도구 띠와 상관없이 늘 같다(달라지면 글만 움직여 저장한 글 상자·그림이 어긋난다)', () => {
    const overlay = readFileSync(join(__dirname, 'pdf-overlay.css'), 'utf8')
    expect(overlay).not.toMatch(/doc-format-strip\)[^{]*\.markdown-pane[^{]*\{[^}]*padding-top/)
    expect(css).toContain('padding: 40px 24px 40px;')
  })
})
