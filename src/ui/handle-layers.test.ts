import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const rule = (css: string, selector: string) => {
  const start = css.indexOf(selector)
  if (start < 0) return ''
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
}
const zIndex = (css: string, selector: string) => Number(/z-index:\s*(\d+)/u.exec(rule(css, selector))?.[1] ?? 0)

// 실제 배치는 jsdom 에서 볼 수 없어 CSS 규칙을 본다
describe('겹침 · 초점 CSS', () => {
  it('떠 있는 칸 크기 손잡이는 아래 막대와 노트 목록보다 위다', () => {
    const handle = zIndex(read('./floating-panes.css'), '.pane-float-resize {')
    expect(handle).toBeGreaterThan(zIndex(read('./workspace-surface.css'), '\n.pane-bottom-bar {'))
    expect(handle).toBeGreaterThan(zIndex(read('./note-ticket.css'), ':is(.markdown-memo-bar-body)>.pdf-memo-bar-scroll { z-index'))
  })

  it('양쪽 바꾸기 단추는 숨어 있어도 Tab 초점을 받고, 초점을 받으면 보인다', () => {
    const css = read('./layout-transitions.css')
    expect(rule(css, '.pane-swap-btn {')).not.toContain('visibility: hidden')
    expect(rule(css, '.pane-swap-btn:focus-visible {')).toContain('opacity: 1')
  })

  it('버전 후보 목록의 줄은 눌리지 않는다', () => {
    expect(rule(read('./version-groups.css'), '.stack-candidates {')).toContain('grid-auto-rows: max-content')
  })
})

describe('메뉴 겹침', () => {
  it('서식 메뉴 · 우클릭 메뉴는 편집 화면의 떠 있는 막대보다 위다', () => {
    const bar = zIndex(read('./markdown-edit.css'), '.md-float {')
    expect(zIndex(read('./theme-layout.css'), '\n.pane-tab-context {')).toBeGreaterThan(bar)
    expect(zIndex(read('./context-menu.css'), '.app-context-menu {')).toBeGreaterThan(bar)
  })
})

describe('Markdown 필기 층 CSS', () => {
  it('화면 밖 메모에 초점이 가도 층이 굴러가지 않는다', () => {
    const host = rule(read('./whale-theme.css'), '.markdown-write-host {')
    expect(host).toContain('overflow: clip')
  })
})
