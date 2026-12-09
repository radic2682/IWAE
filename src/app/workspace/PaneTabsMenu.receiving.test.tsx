// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { PaneTabsMenu } from './PaneTabsMenu'
import type { Tab, TabsState } from './tabs'
import { allCssRules, declarationsOf } from '../cssRules.testutil'

afterEach(cleanup)

const state: TabsState = {
  tabs: [{ id: 'A.iwnote', title: 'A', kind: 'memoNote' }, { id: 'B.iwnote', title: 'B', kind: 'memoNote' }],
  activeId: 'A.iwnote',
}
const base = { label: '노트', onActivate: vi.fn(), onClose: vi.fn() }

describe('PaneTabsMenu — 메모를 받는 노트 탭 표시', () => {
  it('받는 탭 하나에만 제목 뒤에 쟁반 표시와 풍선 도움말이 붙는다', () => {
    const { container } = render(<PaneTabsMenu {...base} state={state} receivingTitle={(tab: Tab) => (tab.id === 'A.iwnote' ? '0번 칸 PDF의 메모를 받는 노트' : null)} />)
    const badges = container.querySelectorAll('[data-memo-receiving]')
    expect(badges).toHaveLength(1)
    const badge = badges[0]!
    expect(badge.getAttribute('title')).toBe('0번 칸 PDF의 메모를 받는 노트')
    expect(badge.closest('.pane-top-tab')?.getAttribute('data-tab-id')).toBe('A.iwnote')
    expect(badge.querySelector('svg')).not.toBeNull()
    // 제목 글자 뒤에 놓인다
    const title = badge.closest('.pane-top-tab-title')!
    expect(title.lastElementChild).toBe(badge)
  })

  it('받는 곳이 없으면 어느 탭에도 없다', () => {
    const { container } = render(<PaneTabsMenu {...base} state={state} />)
    expect(container.querySelector('[data-memo-receiving]')).toBeNull()
  })

  it('표시 모양: 20x18 · 둥글기 5 · 강조색 16% 바탕 · 왼쪽 6px', () => {
    const rule = allCssRules().filter((r) => r.selectors.includes('.pane-top-tab-receiving')).map((r) => declarationsOf(r.body))[0]!
    expect(rule.width).toBe('20px')
    expect(rule.height).toBe('18px')
    expect(rule['border-radius']).toBe('5px')
    expect(rule['margin-left']).toBe('6px')
    expect(rule.color).toBe('var(--accent)')
    expect(rule.background).toMatch(/var\(--accent\) 16%/u)
  })
})
