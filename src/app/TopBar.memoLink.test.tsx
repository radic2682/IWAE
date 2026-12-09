// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from './TopBar'
import type { ToolbarOwner } from './topBarToolbar'
import { resetPlacesForTest, setPlace } from '../ui/format/formatBarPlace'
import type { TopBarMemoLink } from './notes/MemoLinkChip'

const props = { sidebarCollapsed: false, onToggleSidebar: vi.fn(), sidebarMode: 'library' as const, onSidebarModeChange: vi.fn(), sidebarPx: 240 }
const pdf: ToolbarOwner = { channel: 'blue', number: 0, kind: 'pdf' }
const link: TopBarMemoLink = { docPane: 'a', notePane: 'b', number: 1, channel: 'blue', title: '노트' }

beforeEach(() => { localStorage.clear(); resetPlacesForTest() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('TopBar — 이어진 노트 칩', () => {
  it('주인 칩 바로 뒤(버전 칩 자리 앞)에 「→ 노트 칩」이 오고, 값이 없으면 없다', () => {
    const { container, rerender } = render(<TopBar {...props} toolbarOwner={pdf} memoLink={link} />)
    const owner = container.querySelector('.topbar-owner-chip:not(.topbar-link-chip)')!
    const arrow = owner.nextElementSibling!
    expect(arrow.classList.contains('topbar-link-arrow')).toBe(true)
    const chip = arrow.nextElementSibling!
    expect(chip.classList.contains('topbar-link-chip')).toBe(true)
    expect(chip.querySelector('.topbar-owner-number')?.textContent).toBe('1')
    expect(chip.nextElementSibling?.classList.contains('topbar-version-slot')).toBe(true)
    rerender(<TopBar {...props} toolbarOwner={pdf} memoLink={null} />)
    expect(container.querySelector('.topbar-link-chip')).toBeNull()
    expect(container.querySelector('.topbar-link-arrow')).toBeNull()
    rerender(<TopBar {...props} toolbarOwner={null} memoLink={link} />)
    expect(container.querySelector('.topbar-link-chip')).toBeNull()
  })

  it('붙어 있는 도구줄 자리가 420px 보다 좁으면 감춘다. 떠 있는 카드는 늘 보인다', () => {
    const rect = (width: number) => ({ width, height: 36, left: 0, top: 0, right: width, bottom: 36, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rect(300))
    const { container } = render(<TopBar {...props} toolbarOwner={pdf} memoLink={link} />)
    expect(container.querySelector('.topbar-link-chip')).toBeNull()
    act(() => setPlace('toolbar', { mode: 'float', x: 40, y: 80 }))
    expect(container.querySelector('.topbar-link-chip')).not.toBeNull()
  })
})

describe('TopBar — 서식 띠 자리(떠 있는 카드의 아래 줄)', () => {
  it('붙어 있으면 자리가 없고, 떠 있으면 도구줄 카드 안 맨 끝에 생겨 App 에 알린다. 다시 붙이면 null', () => {
    const slots: (HTMLElement | null)[] = []
    const { container } = render(<TopBar {...props} toolbarOwner={pdf} stripSlotRef={(element) => slots.push(element)} />)
    expect(container.querySelector('.topbar-strip-slot')).toBeNull()
    act(() => setPlace('toolbar', { mode: 'float', x: 40, y: 80 }))
    const host = container.querySelector('.topbar-toolbar-host')!
    const slot = container.querySelector('.topbar-strip-slot')!
    expect(slot.parentElement).toBe(host)
    expect(host.lastElementChild).toBe(slot)
    expect(slots.at(-1)).toBe(slot)
    act(() => setPlace('toolbar', { mode: 'left' }))
    expect(container.querySelector('.topbar-strip-slot')).toBeNull()
    expect(slots.at(-1)).toBeNull()
  })
})

describe('stripExtraOf — 카드가 띠까지 한 카드로 창 안에 가두어지는 높이', () => {
  it('띠가 들어 있는 아래 줄만 센다(위 줄 테두리와 겹치는 1px 은 뺀다)', async () => {
    const { stripExtraOf } = await import('./toolbarFloat')
    const card = document.createElement('div')
    const slot = document.createElement('div')
    slot.className = 'topbar-strip-slot'
    card.appendChild(slot)
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue({ height: 38 } as DOMRect)
    expect(stripExtraOf(card)).toBe(0)
    slot.appendChild(document.createElement('div'))
    expect(stripExtraOf(card)).toBe(37)
  })
})
