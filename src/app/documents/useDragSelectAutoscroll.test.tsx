// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dragScrollSpeed, useDragSelectAutoscroll } from './useDragSelectAutoscroll'

describe('dragScrollSpeed', () => {
  it('가운데에서는 굴리지 않고, 가장자리 띠에 들어서야 굴리며, 멀어질수록 빠르되 상한이 있다', () => {
    expect(dragScrollSpeed(300, 0, 600)).toBe(0)
    expect(dragScrollSpeed(590, 0, 600)).toBeGreaterThan(0)
    expect(dragScrollSpeed(10, 0, 600)).toBeLessThan(0)
    expect(dragScrollSpeed(600, 0, 600)).toBeLessThan(dragScrollSpeed(660, 0, 600))
    // 칸 밖 아주 멀리여도 상한(브라우저 기본처럼 끝까지 날아가지 않는다)
    expect(dragScrollSpeed(5000, 0, 600)).toBe(700)
    expect(dragScrollSpeed(-5000, 0, 600)).toBe(-700)
  })
})

function Fixture({ enabled = true }: { enabled?: boolean }) {
  const ref = useRef<HTMLElement | null>(null)
  useDragSelectAutoscroll(ref, enabled)
  return <article ref={ref} data-testid="article"><p>글</p></article>
}

describe('useDragSelectAutoscroll', () => {
  let frames: FrameRequestCallback[] = []
  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  const runFrame = (time: number) => act(() => { const pending = frames; frames = []; pending.forEach((callback) => callback(time)) })

  it('누르는 동안 브라우저 자동 굴림을 끄고(overflow hidden) 놓으면 되돌린다', () => {
    const view = render(<Fixture />)
    const article = view.getByTestId('article')
    fireEvent.pointerDown(article, { button: 0, clientX: 10, clientY: 10 })
    expect(article.style.overflowY).toBe('hidden')
    fireEvent.pointerUp(window)
    expect(article.style.overflowY).toBe('')
  })

  it('포인터가 아래 가장자리를 벗어나면 앱이 정해진 속도로 굴린다(한 번에 끝까지 가지 않는다)', () => {
    const view = render(<Fixture />)
    const article = view.getByTestId('article')
    article.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 400, width: 400, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    Object.defineProperty(article, 'scrollHeight', { configurable: true, value: 5000 })
    Object.defineProperty(article, 'clientHeight', { configurable: true, value: 600 })
    fireEvent.pointerDown(article, { button: 0, clientX: 10, clientY: 300 })
    // 포인터가 칸 아래(아래 막대 위)로 한참 나갔다
    fireEvent(window, Object.assign(new Event('pointermove', { bubbles: true }), { clientX: 10, clientY: 900 }))
    runFrame(1000)
    runFrame(1016)
    runFrame(1032)
    // 3 프레임(약 48ms)에 상한 700px/초 이하만 굴렀다
    expect(article.scrollTop).toBeGreaterThan(0)
    expect(article.scrollTop).toBeLessThan(50)
    fireEvent.pointerUp(window)
  })

  it('종이가 가로로 굴러가면 왼쪽·오른쪽 가장자리에서도 굴린다', () => {
    const view = render(<Fixture />)
    const article = view.getByTestId('article')
    article.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 400, width: 400, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    Object.defineProperty(article, 'scrollWidth', { configurable: true, value: 1200 })
    Object.defineProperty(article, 'clientWidth', { configurable: true, value: 400 })
    fireEvent.pointerDown(article, { button: 0, clientX: 100, clientY: 300 })
    fireEvent(window, Object.assign(new Event('pointermove', { bubbles: true }), { clientX: 700, clientY: 300 }))
    runFrame(1000)
    runFrame(1016)
    runFrame(1032)
    expect(article.scrollLeft).toBeGreaterThan(0)
    expect(article.scrollLeft).toBeLessThan(50)
    fireEvent.pointerUp(window)
  })

  it('쓰지 않는 도구(손·영역)에서는 켜지 않는다', () => {
    const view = render(<Fixture enabled={false} />)
    const article = view.getByTestId('article')
    fireEvent.pointerDown(article, { button: 0 })
    expect(article.style.overflowY).toBe('')
  })
})
