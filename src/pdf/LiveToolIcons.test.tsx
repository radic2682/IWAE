// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { LiveDrawIcon, LiveHighlighterIcon } from './LiveToolIcons'
import { patchToolStyle } from './overlayToolStore'
import { setHighlightTool } from './highlightToolStore'
import { PenIcon, EraserIcon, BoxMemoIcon } from '../ui/icons/toolIcons'

describe('색 도구 아이콘', () => {
  afterEach(() => { cleanup(); patchToolStyle('pen', { color: '#d9363e' }); setHighlightTool({ color: 'yellow' }) })

  it('펜 아이콘은 펜의 지금 색을 --tool-color 로 받고, 색을 바꾸면 따라간다', () => {
    const { container } = render(<LiveDrawIcon id="pen" size={17} />)
    const svg = () => container.querySelector('svg') as SVGElement
    expect(svg().style.getPropertyValue('--tool-color')).toBe('#d9363e')
    act(() => patchToolStyle('pen', { color: '#1a73e8' }))
    expect(svg().style.getPropertyValue('--tool-color')).toBe('#1a73e8')
  })

  it('고른 덮개의 색(color)이 있으면 그것을 쓴다', () => {
    const { container } = render(<LiveDrawIcon id="rect" color="#188038" />)
    expect((container.querySelector('svg') as SVGElement).style.getPropertyValue('--tool-color')).toBe('#188038')
  })

  it('형광펜 아이콘은 지금 형광펜 색 id 를 data-hl 로 단다', () => {
    const { container } = render(<LiveHighlighterIcon />)
    expect(container.querySelector('svg')?.getAttribute('data-hl')).toBe('yellow')
    act(() => setHighlightTool({ color: 'green' }))
    expect(container.querySelector('svg')?.getAttribute('data-hl')).toBe('green')
  })

  it('두 톤: 선 1.6, 몸통 면은 글자색 .2, 색 칠은 변수로 받는다', () => {
    const { container } = render(<><PenIcon /><EraserIcon /><BoxMemoIcon /></>)
    const svgs = Array.from(container.querySelectorAll('svg'))
    for (const svg of svgs) expect(svg.getAttribute('stroke-width')).toBe('1.6')
    expect(svgs[0]!.querySelector('path[fill="currentColor"][fill-opacity="0.2"]')).not.toBeNull()
    expect(svgs[0]!.innerHTML).toContain('var(--tool-color, var(--tool-pen))')
    expect(svgs[1]!.innerHTML).toContain('var(--tool-erase)')
    expect(svgs[2]!.innerHTML).toContain('var(--tool-memo)')
  })
})
