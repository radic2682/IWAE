// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownModeSwitch } from './MarkdownModeSwitch'

afterEach(cleanup)

describe('Markdown 보기 방식 고르개', () => {
  it('읽기 · 편집 · 원문 · 나란히 네 가지를 보이고 지금 방식을 눌린 것으로 표시한다', () => {
    render(<MarkdownModeSwitch mode="source" onChange={vi.fn()} />)
    const names = screen.getAllByRole('button').map((button) => button.textContent)
    expect(names).toEqual(['읽기', '편집', '원문', '나란히'])
    expect(screen.getByRole('button', { name: '원문' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '읽기' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('다른 방식을 누르면 알리고, 지금 방식을 다시 눌러도 알리지 않는다', () => {
    const onChange = vi.fn()
    render(<MarkdownModeSwitch mode="read" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '읽기' }))
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '나란히' }))
    expect(onChange).toHaveBeenCalledWith('split')
  })
})
