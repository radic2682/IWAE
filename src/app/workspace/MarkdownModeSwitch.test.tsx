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

  it('가져온 파일은 읽기와 「편집 허용」만 보이고, 편집 · 원문 · 나란히는 없다', () => {
    render(<MarkdownModeSwitch mode="read" onChange={vi.fn()} editAllowed={false} onAllowEdit={vi.fn()} />)
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['읽기', '편집 허용'])
    expect(screen.queryByRole('button', { name: '원문' })).toBeNull()
    const allow = screen.getByRole('button', { name: '편집 허용' })
    expect(allow.getAttribute('title')).toBe('이 파일을 IWAE에서 고칠 수 있게 합니다')
    expect(allow.className).toContain('md-allow-edit')
  })

  it('「편집 허용」을 누르면 알린다', () => {
    const onAllowEdit = vi.fn()
    render(<MarkdownModeSwitch mode="read" onChange={vi.fn()} editAllowed={false} onAllowEdit={onAllowEdit} />)
    fireEvent.click(screen.getByRole('button', { name: '편집 허용' }))
    expect(onAllowEdit).toHaveBeenCalledTimes(1)
  })
})
