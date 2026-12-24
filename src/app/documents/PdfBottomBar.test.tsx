// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { PdfBottomBar } from './PdfBottomBar'
import { installTreeKeyboard } from '../../ui/treeKeyboard'

describe('PdfBottomBar', () => {
  it('페이지 이동·맞춤·배율 조작을 한 줄에 제공한다', () => {
    render(<PdfBottomBar zoomPercent={100} page={7} pageCount={12} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onZoomChange={vi.fn()} onPageChange={vi.fn()} onFitWidth={vi.fn()} onFitPage={vi.fn()} />)

    expect(screen.getByRole('textbox', { name: '쪽' })).toHaveProperty('value', '7')
    expect(screen.getByText('/ 12')).toBeDefined()
    expect(screen.getByRole('slider', { name: '배율' })).toHaveProperty('value', '100')
    expect(screen.getByRole('spinbutton', { name: '배율 직접 입력' })).toHaveProperty('value', '100')
    // 책갈피는 스크롤 막대 옆 핀으로, 쪽 배치는 위 줄로 옮겼다
    expect(screen.queryByRole('button', { name: /책갈피/ })).toBeNull()
    expect(screen.queryByRole('button', { name: '두 장 보기' })).toBeNull()
  })

  it('폭 맞춤이 켜져 있으면 폭 맞춤 버튼이 눌린 상태로 보인다', () => {
    const props = { zoomPercent: 100, page: 1, pageCount: 3, onZoomIn: vi.fn(), onZoomOut: vi.fn(), onZoomChange: vi.fn(), onPageChange: vi.fn(), onFitWidth: vi.fn(), onFitPage: vi.fn() }
    const view = render(<PdfBottomBar {...props} fitWidthActive />)
    expect(screen.getByRole('button', { name: '폭 맞춤' }).getAttribute('aria-pressed')).toBe('true')
    view.rerender(<PdfBottomBar {...props} fitWidthActive={false} />)
    expect(screen.getByRole('button', { name: '폭 맞춤' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('이전·다음 페이지와 배율 슬라이더가 동작한다', () => {
    const onPageChange = vi.fn()
    const onZoomChange = vi.fn()
    render(<PdfBottomBar zoomPercent={100} page={7} pageCount={12} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onZoomChange={onZoomChange} onPageChange={onPageChange} onFitWidth={vi.fn()} onFitPage={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: '이전 쪽' }))
    fireEvent.click(screen.getByRole('button', { name: '다음 쪽' }))
    fireEvent.change(screen.getByRole('slider', { name: '배율' }), { target: { value: '130' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: '배율 직접 입력' }), { target: { value: '150' } })
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: '배율 직접 입력' }), { key: 'Enter' })

    expect(onPageChange).toHaveBeenNthCalledWith(1, 6)
    expect(onPageChange).toHaveBeenNthCalledWith(2, 8)
    expect(onZoomChange).toHaveBeenCalledWith(130)
    expect(onZoomChange).toHaveBeenCalledWith(150)
  })

  it('좁은 패널에서 마우스 휠로 가려진 하단 도구를 가로 이동한다', () => {
    const { container } = render(<PdfBottomBar zoomPercent={100} page={7} pageCount={12} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onZoomChange={vi.fn()} onPageChange={vi.fn()} onFitWidth={vi.fn()} onFitPage={vi.fn()} />)
    const surface = container.querySelector('.pdf-bottom-bar-surface') as HTMLElement
    Object.defineProperties(surface, {
      clientWidth: { configurable: true, value: 320 },
      scrollWidth: { configurable: true, value: 540 },
    })

    fireEvent.wheel(surface, { deltaY: 90 })

    expect(surface.scrollLeft).toBe(90)
  })
})

describe('PdfBottomBar: 쪽·배율 칸 입력', () => {
  const setup = (onGoto = vi.fn().mockResolvedValue(true)) => {
    const onPageChange = vi.fn()
    const onZoomChange = vi.fn()
    render(<PdfBottomBar zoomPercent={100} page={3} pageCount={60} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onZoomChange={onZoomChange} onPageChange={onPageChange} onFitWidth={vi.fn()} onFitPage={vi.fn()} onGoto={onGoto} />)
    const field = screen.getByRole('textbox', { name: '쪽' }) as HTMLInputElement
    const type = (value: string) => { field.focus(); fireEvent.change(field, { target: { value } }) }
    return { onGoto, onPageChange, onZoomChange, field, type }
  }

  it('점 번호(13.7)는 쪽이 아니라 절 찾기로 가고, 정수는 쪽으로 간다', () => {
    const { onGoto, onPageChange, field, type } = setup()
    type('13.7')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onGoto).toHaveBeenCalledWith('13.7')
    expect(onPageChange).not.toHaveBeenCalled()
    type('14')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onPageChange).toHaveBeenCalledWith(14)
  })

  it('Enter 는 한 번만 확정한다', () => {
    const { onPageChange, field, type } = setup()
    type('50')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onPageChange).toHaveBeenCalledTimes(1)
  })

  it('Esc 는 되돌리고 그 자리에 있는다', () => {
    const { onPageChange, field, type } = setup()
    type('50')
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(onPageChange).not.toHaveBeenCalled()
    expect(field.value).toBe('3')
  })

  it('배율 칸을 그대로 두거나 비우고 나가면 아무것도 바꾸지 않는다', () => {
    const { onZoomChange } = setup()
    const zoom = screen.getByRole('spinbutton', { name: '배율 직접 입력' }) as HTMLInputElement
    fireEvent.blur(zoom)
    fireEvent.change(zoom, { target: { value: '' } })
    fireEvent.blur(zoom)
    expect(onZoomChange).not.toHaveBeenCalled()
    expect(zoom.value).toBe('100')
  })
})

describe('PdfBottomBar: 쪽 칸과 줄 넘기기', () => {
  const base = { zoomPercent: 100, onZoomIn: vi.fn(), onZoomOut: vi.fn(), onZoomChange: vi.fn(), onFitWidth: vi.fn(), onFitPage: vi.fn() }

  it('절·표 번호로 간 뒤에는 칸이 간 쪽을 보인다', async () => {
    let finish = () => undefined as void
    const onGoto = vi.fn(() => new Promise<boolean>((resolve) => { finish = () => resolve(true) }))
    const view = render(<PdfBottomBar {...base} page={1} pageCount={12} onPageChange={vi.fn()} onGoto={onGoto} />)
    const field = view.container.querySelector('input.bottombar-goto') as HTMLInputElement
    field.focus()
    fireEvent.change(field, { target: { value: 'p.3' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    view.rerender(<PdfBottomBar {...base} page={3} pageCount={12} onPageChange={vi.fn()} onGoto={onGoto} />)
    await act(async () => { finish() })
    expect(field.value).toBe('3')
    view.unmount()
  })

  it('1쪽에서 0을 치면 칸이 1로 돌아온다', () => {
    const view = render(<PdfBottomBar {...base} page={1} pageCount={12} onPageChange={vi.fn()} />)
    const field = view.container.querySelector('input.bottombar-goto') as HTMLInputElement
    field.focus()
    fireEvent.change(field, { target: { value: '0' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('1')
    view.unmount()
  })

  it('두 장 보기에서 이전·다음 쪽은 한 줄씩 간다', () => {
    const onPageChange = vi.fn()
    const view = render(<PdfBottomBar {...base} page={4} pageCount={8} pageStep={2} onPageChange={onPageChange} />)
    fireEvent.click(within(view.container).getByRole('button', { name: '다음 쪽' }))
    fireEvent.click(within(view.container).getByRole('button', { name: '이전 쪽' }))
    expect(onPageChange.mock.calls).toEqual([[5], [1]])
    view.rerender(<PdfBottomBar {...base} page={7} pageCount={8} pageStep={2} onPageChange={onPageChange} />)
    expect(within(view.container).getByRole('button', { name: '다음 쪽' })).toHaveProperty('disabled', true)
    view.unmount()
  })

  it('「더 보기」 메뉴에서 ↓ 한 번은 한 항목만 옮긴다(앱 전역 메뉴 키가 함께 있어도)', () => {
    installTreeKeyboard()
    // 다 접히게: 막대가 늘 넘치는 것처럼
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 100 })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 1000 })
    const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    try {
      const view = render(<PdfBottomBar {...base} page={3} pageCount={12} onPageChange={vi.fn()} />)
      fireEvent.click(within(view.container).getByRole('button', { name: '더 보기' }))
      const items = [...document.querySelectorAll<HTMLButtonElement>('.pdf-bottom-more-menu [role="menuitem"]:not(:disabled)')]
      expect(document.activeElement).toBe(items[0])
      fireEvent.keyDown(items[0]!, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(items[1])
      view.unmount()
    } finally {
      rects.mockRestore()
      Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth')
    }
  })
})
