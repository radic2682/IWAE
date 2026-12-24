// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PaneTabsMenu } from './PaneTabsMenu'
import type { TabsState } from './tabs'

const state: TabsState = {
  tabs: [
    { id: 'spec', title: 'HTTP Semantics Guide', kind: 'pdf' },
    { id: 'book', title: 'Rust Handbook', kind: 'pdf' },
  ],
  activeId: 'book',
}

describe('PaneTabsMenu', () => {
  it('열린 문서마다 상단에 탭 하나를 그리고 활성 탭을 표시한다', () => {
    render(<PaneTabsMenu state={state} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)

    expect(screen.getByRole('tab', { name: 'HTTP Semantics Guide' }).getAttribute('aria-selected')).toBe('false')
    expect(screen.getByRole('tab', { name: 'Rust Handbook' }).getAttribute('aria-selected')).toBe('true')
  })

  it('목록 단추로 열린 탭 목록을 열고 선택한 탭으로 전환한다', () => {
    const onActivate = vi.fn()
    render(<PaneTabsMenu state={state} label="PDF" onActivate={onActivate} onClose={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /탭 목록/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'HTTP Semantics Guide' }))

    expect(onActivate).toHaveBeenCalledWith('spec')
  })

  it('탭을 우클릭하면 닫기·다른 탭 모두 닫기 메뉴가 뜬다', () => {
    const onClose = vi.fn()
    render(<PaneTabsMenu state={state} label="PDF" onActivate={vi.fn()} onClose={onClose} />)

    fireEvent.contextMenu(screen.getByRole('tab', { name: 'Rust Handbook' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '다른 탭 모두 닫기' }))

    expect(onClose).toHaveBeenCalledTimes(state.tabs.length - 1)
    expect(onClose).not.toHaveBeenCalledWith(state.tabs.find((tab) => tab.title === 'Rust Handbook')!.id)
  })

  it('탭 우클릭 메뉴는 첫 항목에 초점이 있어도 Escape 로 닫히고 초점이 탭으로 돌아간다', async () => {
    render(<PaneTabsMenu state={state} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)

    const tab = screen.getByRole('tab', { name: 'Rust Handbook' })
    fireEvent.contextMenu(tab)
    const first = screen.getAllByRole('menuitem')[0]!
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Escape' })

    expect(screen.queryByRole('menu', { name: /탭 메뉴/ })).toBeNull()
    await vi.waitFor(() => expect(document.activeElement).toBe(tab))
  })

  it('목록에서 탭을 닫을 수 있다', () => {
    const onClose = vi.fn()
    render(<PaneTabsMenu state={state} label="PDF" onActivate={vi.fn()} onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: /탭 목록/ }))
    fireEvent.click(screen.getByRole('button', { name: 'HTTP Semantics Guide 목록에서 닫기' }))

    expect(onClose).toHaveBeenCalledWith('spec')
  })

  it('탭이 많아도 목록 버튼으로 원하는 탭을 선택한다', () => {
    const onActivate = vi.fn()
    const many: TabsState = {
      tabs: Array.from({ length: 12 }, (_, index) => ({ id: `pdf-${index}`, title: `PDF ${index + 1}`, kind: 'pdf' as const })),
      activeId: 'pdf-11',
    }
    render(<PaneTabsMenu state={many} label="PDF" onActivate={onActivate} onClose={vi.fn()} />)
    expect(screen.getAllByRole('tab')).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: /^열린 PDF 탭 목록 \(\d+개\)$/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF 1' }))
    expect(onActivate).toHaveBeenCalledWith('pdf-0')
  })

  it('× 로 닫으면 남은 탭 폭을 그대로 묶어 두고, 마우스가 탭 줄을 벗어나면 푼다(크롬처럼)', () => {
    const three: TabsState = {
      tabs: [
        { id: 'a', title: 'A', kind: 'pdf' },
        { id: 'b', title: 'B', kind: 'pdf' },
        { id: 'c', title: 'C', kind: 'pdf' },
      ],
      activeId: 'a',
    }
    const onClose = vi.fn()
    const view = render(<PaneTabsMenu state={three} label="PDF" onActivate={vi.fn()} onClose={onClose} />)
    const tabA = view.container.querySelector<HTMLElement>('[data-tab-id="a"]')!
    tabA.getBoundingClientRect = () => ({ width: 180, height: 33, x: 0, y: 0, top: 0, left: 0, right: 180, bottom: 33, toJSON: () => ({}) })

    fireEvent.click(screen.getByRole('button', { name: 'A 닫기' }))
    expect(onClose).toHaveBeenCalledWith('a')
    view.rerender(<PaneTabsMenu state={{ tabs: three.tabs.slice(1), activeId: 'b' }} label="PDF" onActivate={vi.fn()} onClose={onClose} />)
    const tabB = view.container.querySelector<HTMLElement>('[data-tab-id="b"]')!
    expect(tabB.style.width).toBe('180px')

    fireEvent.pointerLeave(view.container.querySelector('.pane-tabs-strip')!)
    expect(view.container.querySelector<HTMLElement>('[data-tab-id="b"]')!.style.width).toBe('')
  })

  it('폭이 다른 보는 탭과 나머지 탭은 폭을 따로 묶는다(닫은 탭의 폭이 다른 탭으로 옮겨 가지 않는다)', () => {
    const three: TabsState = {
      tabs: [{ id: 'a', title: 'A', kind: 'pdf' }, { id: 'b', title: 'B', kind: 'pdf' }, { id: 'c', title: 'C', kind: 'pdf' }],
      activeId: 'c',
    }
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.classList.contains('pane-top-tab-active') ? 240 : 40
      return { left: 0, top: 0, right: width, bottom: 28, width, height: 28, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    })
    const widthOf = (id: string) => document.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!.style.width
    const view = render(<PaneTabsMenu state={three} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    // 안 보는 탭을 닫는다: 보는 탭은 그대로 넓다
    fireEvent.click(screen.getByRole('button', { name: 'A 닫기' }))
    view.rerender(<PaneTabsMenu state={{ tabs: three.tabs.slice(1), activeId: 'c' }} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    expect([widthOf('b'), widthOf('c')]).toEqual(['40px', '240px'])
    view.unmount()
    // 보는 탭을 닫는다: 나머지는 그대로 좁고, 새로 보는 탭만 넓다
    const again = render(<PaneTabsMenu state={three} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'C 닫기' }))
    again.rerender(<PaneTabsMenu state={{ tabs: three.tabs.slice(0, 2), activeId: 'b' }} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    expect([widthOf('a'), widthOf('b')]).toEqual(['40px', '240px'])
    rect.mockRestore()
  })

  it('가운데 단추(휠 클릭)로 탭을 닫는다', () => {
    const onClose = vi.fn()
    const view = render(<PaneTabsMenu state={state} label="PDF" onActivate={vi.fn()} onClose={onClose} />)
    fireEvent(view.container.querySelector('[data-tab-id="spec"]')!, new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(onClose).toHaveBeenCalledWith('spec')
  })

  it('열린 탭이 없으면 빈 제목을 보여주고 메뉴를 열지 않는다', () => {
    render(
      <PaneTabsMenu
        state={{ tabs: [], activeId: null }}
        label="캔버스"
        onActivate={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    const empty = screen.getByRole('group', { name: '열린 캔버스 없음' })
    // 머리에는 안내 글자가 없다(본문의 「빈 칸」 과 겹말) — 이름은 접근성 이름으로만 남는다
    expect(screen.queryByText('열린 캔버스 없음')).toBeNull()
    fireEvent.contextMenu(empty)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('PaneTabsMenu — 말풍선(title)은 이름이 다 안 보이는 탭에만', () => {
  const three: TabsState = {
    tabs: [
      { id: 'a', title: 'Fits', kind: 'pdf' },
      { id: 'b', title: 'A very long title that is cut', kind: 'pdf' },
      { id: 'c', title: 'Icon only', kind: 'pdf' },
    ],
    activeId: 'a',
  }
  const widths = { clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'), scrollWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth') }
  afterEach(() => {
    if (widths.clientWidth !== undefined) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widths.clientWidth)
    if (widths.scrollWidth !== undefined) Object.defineProperty(Element.prototype, 'scrollWidth', widths.scrollWidth)
    document.head.querySelectorAll('style[data-test]').forEach((style) => style.remove())
  })

  it('이름이 다 보이는 탭에는 title 이 없고, 줄임표로 잘린 탭 · 아이콘만 남은 탭에만 이름이 말풍선으로 붙는다', () => {
    // jsdom 에는 레이아웃이 없다: 탭 폭 200 · 이름 칸 폭 50, 긴 이름만 내용이 120(잘림)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return (this as HTMLElement).classList.contains('pane-top-tab-label') ? 50 : 200 } })
    Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get() { return (this as HTMLElement).textContent?.startsWith('A very long') === true && (this as HTMLElement).classList.contains('pane-top-tab-label') ? 120 : 50 } })
    const style = document.createElement('style')
    style.dataset.test = ''
    style.textContent = '[data-tab-id="c"] .pane-top-tab-label { display: none; }'
    document.head.append(style)
    render(<PaneTabsMenu state={three} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('tab', { name: 'Fits' }).hasAttribute('title')).toBe(false)
    expect(screen.getByRole('tab', { name: 'A very long title that is cut' }).getAttribute('title')).toBe('A very long title that is cut')
    expect(screen.getByRole('tab', { name: 'Icon only' }).getAttribute('title')).toBe('Icon only')
  })

  it('× 로 닫아 탭 폭을 묶어 둔 동안에도 말풍선이 다시 잰다(줄 폭이 그대로여도 탭 폭이 바뀐다)', () => {
    // 묶이기 전에는 이름이 다 보이고(내용 50 ≤ 이름 칸 50), 묶인 뒤(.pane-tabs-strip-frozen)에는 이름 칸이 좁아져 잘린다
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        const element = this as HTMLElement
        return element.classList.contains('pane-top-tab-label') && element.closest('.pane-tabs-strip-frozen') !== null ? 20 : element.classList.contains('pane-top-tab-label') ? 50 : 200
      },
    })
    Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get() { return 50 } })
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 90, bottom: 28, width: 90, height: 28, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
    render(<PaneTabsMenu state={three} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('tab', { name: 'Fits' }).hasAttribute('title')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Icon only 닫기' }))
    expect(document.querySelector('.pane-tabs-strip-frozen')).not.toBeNull()
    expect(screen.getByRole('tab', { name: 'Fits' }).getAttribute('title')).toBe('Fits')
    rect.mockRestore()
  })
})

describe('PaneTabsMenu — 이름과 우클릭 메뉴 자리', () => {
  it('이름이 「탭」인 칸의 목록 단추는 「열린 탭 목록」이다', () => {
    render(<PaneTabsMenu state={state} label="탭" onActivate={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '열린 탭 목록 (2개)' }))
    expect(screen.getByRole('button', { name: '탭 목록 닫기' })).toBeDefined()
  })

  it('우클릭 메뉴는 칸 밖(body)에 그린다', () => {
    const { container } = render(<PaneTabsMenu state={state} label="PDF" onActivate={vi.fn()} onClose={vi.fn()} />)
    fireEvent.contextMenu(screen.getByRole('tab', { name: 'Rust Handbook' }))
    const menu = screen.getByRole('menu', { name: 'Rust Handbook 탭 메뉴' })
    expect(container.contains(menu)).toBe(false)
    expect(menu.parentElement).toBe(document.body)
  })
})
