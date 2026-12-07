// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useViewToggleKey } from './useViewToggleKey'

function Probe({ active, toggle }: { readonly active: boolean; readonly toggle: () => void }) {
  useViewToggleKey(active, toggle)
  return <textarea aria-label="글" />
}

describe('Ctrl+E 로 읽기 ↔ 고치기', () => {
  it('켜져 있으면 글 쓰는 칸 안에서도 Ctrl+E 를 받고 앱의 다른 단축키로 넘기지 않는다', () => {
    const toggle = vi.fn()
    const view = render(<Probe active toggle={toggle} />)
    const later = vi.fn()
    window.addEventListener('keydown', later)
    const area = view.getByLabelText('글')
    const event = new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true, cancelable: true })
    area.dispatchEvent(event)
    expect(toggle).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
    expect(later).not.toHaveBeenCalled()
    window.removeEventListener('keydown', later)
  })

  it('꺼져 있거나 다른 키 조합이면 받지 않는다', () => {
    const toggle = vi.fn()
    const view = render(<Probe active={false} toggle={toggle} />)
    fireEvent.keyDown(window, { key: 'e', ctrlKey: true })
    view.rerender(<Probe active toggle={toggle} />)
    fireEvent.keyDown(window, { key: 'e' })
    fireEvent.keyDown(window, { key: 'e', ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true })
    expect(toggle).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'E', metaKey: true })
    expect(toggle).toHaveBeenCalledTimes(1)
  })
})
