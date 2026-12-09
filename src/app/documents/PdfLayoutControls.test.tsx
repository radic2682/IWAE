// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DisplayMenuButton, PdfPageLayoutButtons } from './PdfLayoutControls'

describe('PDF 쪽 배치 단추', () => {
  it('한 · 두 · 세 장은 묶음 하나로 고르고, 연속 보기는 따로 켜고 끈다', () => {
    const onChange = vi.fn()
    const { container } = render(<PdfPageLayoutButtons layout={{ spread: 'single', continuous: true }} onChange={onChange} buttonClassName="b" />)
    const order = [...container.querySelectorAll('button')].map((element) => element.getAttribute('aria-label'))
    expect(order).toEqual(['한 장 보기', '두 장 보기', '세 장 보기', '연속 보기'])
    expect(container.querySelectorAll('.tb-seg > button')).toHaveLength(3)
    expect(screen.getByRole('button', { name: '한 장 보기' }).classList.contains('tb-seg-on')).toBe(true)
    expect(screen.getByRole('button', { name: '연속 보기' }).classList.contains('tb-toggle-on')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '세 장 보기' }))
    expect(onChange).toHaveBeenLastCalledWith({ spread: 'triple', continuous: true })
    fireEvent.click(screen.getByRole('button', { name: '연속 보기' }))
    expect(onChange).toHaveBeenLastCalledWith({ spread: 'single', continuous: false })
  })
})

describe('표시 메뉴', () => {
  it('열린 노트 것만은 필터가 있을 때만 나오고, 고르면 값을 알리고 닫힌다', () => {
    const onChange = vi.fn()
    const { rerender } = render(<DisplayMenuButton mode="all" withNotes onChange={onChange} buttonClassName="b" />)
    const button = screen.getByRole('button', { name: '표시' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('menuitemradio').map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    fireEvent.click(screen.getByRole('menuitemradio', { name: '열린 노트 것만' }))
    expect(onChange).toHaveBeenCalledWith('notes')
    expect(screen.queryByRole('menu')).toBeNull()
    rerender(<DisplayMenuButton mode="hide" withNotes={false} onChange={onChange} buttonClassName="b" />)
    fireEvent.click(screen.getByRole('button', { name: '표시' }))
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['모두 보기', '숨기기'])
  })
})
