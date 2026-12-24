// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEscapeToClose } from './useEscapeToClose'

function Menu({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEscapeToClose(open, onClose)
  return null
}
afterEach(cleanup)

describe('useEscapeToClose', () => {
  it('열려 있을 때만 Esc 로 닫고, 그 Esc 를 다른 곳에 넘기지 않는다', () => {
    const onClose = vi.fn()
    const behind = vi.fn()
    document.addEventListener('keydown', behind)
    const view = render(<Menu open onClose={onClose} />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(behind).not.toHaveBeenCalled()
    view.rerender(<Menu open={false} onClose={onClose} />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(behind).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', behind)
  })

  it('겹쳐 열려 있으면 나중에 연 것부터 하나씩 닫고, 한글 조합 중의 Esc 는 건드리지 않는다', () => {
    const outer = vi.fn()
    const inner = vi.fn()
    const view = render(<><Menu open onClose={outer} /><Menu open={false} onClose={inner} /></>)
    view.rerender(<><Menu open onClose={outer} /><Menu open onClose={inner} /></>)
    fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true })
    expect(inner).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect([outer.mock.calls.length, inner.mock.calls.length]).toEqual([0, 1])
    view.rerender(<><Menu open onClose={outer} /><Menu open={false} onClose={inner} /></>)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect([outer.mock.calls.length, inner.mock.calls.length]).toEqual([1, 1])
  })
})
