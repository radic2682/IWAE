// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { afterHoverScroll, dropPendingHover, HOVER_AFTER_SCROLL_MS, watchHoverScroll } from './hoverGate'

describe('스크롤 중 카드 올림', () => {
  beforeEach(() => { vi.useFakeTimers(); watchHoverScroll() })
  afterEach(() => { vi.runAllTimers(); vi.useRealTimers() })
  const scroll = () => document.dispatchEvent(new Event('scroll'))

  it('가만히 있을 때는 바로 알린다', () => {
    const apply = vi.fn()
    afterHoverScroll(apply)
    expect(apply).toHaveBeenCalledOnce()
  })

  it('스크롤 중에는 멈춘 뒤 마지막 것만 알린다', () => {
    const first = vi.fn()
    const last = vi.fn()
    scroll()
    afterHoverScroll(first)
    vi.advanceTimersByTime(HOVER_AFTER_SCROLL_MS - 20)
    scroll()
    afterHoverScroll(last)
    vi.advanceTimersByTime(HOVER_AFTER_SCROLL_MS - 20)
    expect(last).not.toHaveBeenCalled()
    vi.advanceTimersByTime(40)
    expect(first).not.toHaveBeenCalled()
    expect(last).toHaveBeenCalledOnce()
  })

  it('버린 것은 멈춰도 알리지 않는다', () => {
    const apply = vi.fn()
    scroll()
    afterHoverScroll(apply)
    dropPendingHover()
    vi.advanceTimersByTime(HOVER_AFTER_SCROLL_MS * 2)
    expect(apply).not.toHaveBeenCalled()
  })
})
