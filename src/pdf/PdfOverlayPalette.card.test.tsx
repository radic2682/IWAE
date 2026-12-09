// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DocFormatStrip } from './PdfOverlayPalette'
import { TopBarToolbarContext } from '../app/topBarToolbar'
import { PaneIdContext } from '../app/workspace/workspaceContext'
import { allCssRules, declarationsOf } from '../app/cssRules.testutil'
import { detectHostKind } from '../ui/format/useFormatBarPlace'

afterEach(() => { cleanup(); document.body.innerHTML = '' })

function mount(opts: { stripElement: HTMLElement | null; activePane: string | null; pane?: string }) {
  document.body.innerHTML = '<div class="topbar-toolbar-host" data-floating></div><div class="pane-frame" id="frame"></div>'
  const frame = document.getElementById('frame')!
  const host = document.querySelector<HTMLElement>('.topbar-toolbar-host')!
  const slot = document.createElement('div')
  slot.className = 'topbar-strip-slot'
  host.appendChild(slot)
  const value = { element: null, activePane: opts.activePane, stripElement: opts.stripElement === null ? null : slot }
  const view = render(
    <TopBarToolbarContext.Provider value={value}>
      <PaneIdContext.Provider value={opts.pane ?? 'a'}>
        <div id="in-frame"><DocFormatStrip label="펜" icon={null} onClose={() => undefined}><button type="button">굵게</button></DocFormatStrip></div>
      </PaneIdContext.Provider>
    </TopBarToolbarContext.Provider>,
    { container: frame },
  )
  return { view, slot, frame }
}

describe('DocFormatStrip — 떠 있는 도구줄 카드와 한 카드', () => {
  it('도구줄이 떠 있고 이 칸이 만지는 칸이면 띠가 칸 안이 아니라 카드 아래 줄 자리에 있다(칸 안 띠가 없어 40px 비움도 없다)', () => {
    const { slot, frame } = mount({ stripElement: document.createElement('div'), activePane: 'a' })
    expect(slot.querySelector('.doc-format-strip')).not.toBeNull()
    expect(frame.querySelector('.doc-format-strip')).toBeNull()
    expect(slot.querySelector('.doc-format-strip')!.getAttribute('role')).toBe('toolbar')
  })

  it('붙어 있으면(자리 없음) 예전처럼 칸(.pane-frame) 안에 그려진다', () => {
    const { slot, frame } = mount({ stripElement: null, activePane: 'a' })
    expect(slot.querySelector('.doc-format-strip')).toBeNull()
    expect(frame.querySelector('.doc-format-strip')).not.toBeNull()
  })

  it('다른 칸이 만지는 칸이면 이 칸의 띠는 자기 칸에 남는다', () => {
    const { slot, frame } = mount({ stripElement: document.createElement('div'), activePane: 'other' })
    expect(slot.querySelector('.doc-format-strip')).toBeNull()
    expect(frame.querySelector('.doc-format-strip')).not.toBeNull()
  })

  it('카드 안으로 옮겨도 서식 줄 자리 판정은 글 상자 띠(textbox)다(상단바 도구줄로 읽지 않는다)', () => {
    const { slot } = mount({ stripElement: document.createElement('div'), activePane: 'a' })
    expect(detectHostKind(slot.querySelector('button'))).toBe('textbox')
  })
})

describe('떠 있는 카드 + 띠 CSS', () => {
  const rules = allCssRules()
  const bodyOf = (selector: string) => rules.filter((rule) => rule.selectors.includes(selector)).map((rule) => declarationsOf(rule.body))

  it('쪽 칸(.pdf-split)은 띠가 칸 안에 있을 때만 40px 내려간다: 맨 위는 --doc-head-h, 그 값은 칸 안 띠(:has)가 있을 때만 40px', () => {
    expect(bodyOf('.pane-doc .pdf-split').some((decl) => decl.top === 'var(--doc-head-h)')).toBe(true)
    expect(bodyOf('.pane-doc .pane-frame:has(.doc-format-strip)').some((decl) => decl['--doc-head-h'] === '40px')).toBe(true)
  })

  it('아래 줄 자리: 같은 테두리 · 가는 선 · 38px · 아래 모서리만 둥글다. 카드는 아래 모서리와 자기 그림자를 내려놓고 그림자 하나(::after)가 둘을 감싼다', () => {
    const slot = bodyOf('.topbar-strip-slot:not(:empty)')[0]!
    expect(slot.height).toBe('38px')
    expect(slot.top).toBe('100%')
    expect(slot['border-top-color']).toMatch(/70%/u)
    expect(slot['border-radius']).toBe('0 0 var(--r-md) var(--r-md)')
    const card = bodyOf('.topbar-toolbar-host.topbar-toolbar-host[data-floating]:has(> .topbar-strip-slot:not(:empty))')[0]!
    expect(card['box-shadow']).toBe('none')
    expect(card['border-bottom-left-radius']).toBe('0')
    expect(bodyOf('.topbar-toolbar-host[data-floating]:has(> .topbar-strip-slot:not(:empty))::after')[0]!['box-shadow']).toBeDefined()
    // 띠 안 요소는 옛 띠 바탕을 칠하지 않는다
    expect(bodyOf('.topbar-strip-slot > .doc-format-strip')[0]!.background).toBe('transparent')
  })

  it('둘째 줄 모양: 칩은 테두리 · 바탕 없이 28px, 색 동그라미는 24px 자리에 가는 고리, 분절 묶음은 첫째 줄 .tb-seg 를 같이 쓴다', () => {
    const chip = bodyOf('.doc-strip-chip')[0]!
    expect(chip.border).toBe('0')
    expect(chip.background).toBe('transparent')
    expect(chip.height).toBe('28px')
    expect(bodyOf('.doc-strip-swatch')[0]!.width).toBe('24px')
    expect(bodyOf('.doc-strip-swatch-on::after').some((decl) => decl['box-shadow'] === '0 0 0 2px var(--strip-bg), 0 0 0 3.5px var(--text-strong)')).toBe(true)
    expect(bodyOf('.doc-format-strip .tb-seg').length).toBeGreaterThan(0)
    expect(bodyOf('.doc-format-strip .tb-seg > .tb-seg-btn').length).toBeGreaterThan(0)
  })
})
