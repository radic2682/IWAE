// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useZoomAnchor } from './useZoomAnchor'

/**
 * jsdom 은 배치를 하지 않으므로 글 덩어리 세 개를 배율에 비례해 쌓은 가짜 배치를 쓴다.
 * 덩어리 높이 = 기본 높이 × 배율/100, 스크롤 상자는 y 0~400 에 놓인다.
 */
const BASE = [300, 300, 300]
const VIEW = { top: 0, height: 400, left: 0, width: 600 }

function layoutOf(zoom: number, scrollTop: number): readonly { readonly top: number; readonly height: number }[] {
  let top = -scrollTop
  return BASE.map((base) => {
    const height = base * zoom / 100
    const rect = { top, height }
    top += height
    return rect
  })
}

interface Harness { scroller: HTMLElement; blocks: HTMLElement[] }

function Fixture({ zoom, pointer, harness }: {
  zoom: number
  pointer?: { current: { x: number; y: number } | null }
  harness: { current: Harness | null }
}) {
  const ref = useRef<HTMLElement | null>(null)
  useZoomAnchor(ref, zoom, pointer)
  const place = (scroller: HTMLElement | null) => {
    ref.current = scroller
    if (scroller === null) return
    const blocks = Array.from(scroller.children) as HTMLElement[]
    harness.current = { scroller, blocks }
    scroller.getBoundingClientRect = () => ({ ...VIEW, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    blocks.forEach((block, index) => {
      block.getBoundingClientRect = () => {
        const rect = layoutOf(zoom, scroller.scrollTop)[index]!
        const left = 24 + 56 * zoom / 100 - scroller.scrollLeft
        return { top: rect.top, bottom: rect.top + rect.height, height: rect.height, left, right: left + 708 * zoom / 100, width: 708 * zoom / 100, x: left, y: rect.top, toJSON: () => ({}) } as DOMRect
      }
    })
  }
  return (
    <article ref={place}>
      <p>가</p>
      <p>나</p>
      <p>다</p>
    </article>
  )
}

describe('useZoomAnchor', () => {
  beforeEach(() => {
    // 가짜 배치에서 y 에 있는 덩어리를 돌려준다
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: (_x: number, y: number) => {
        const harness = current.current
        if (harness === null) return []
        const index = harness.blocks.findIndex((block) => { const rect = block.getBoundingClientRect(); return y >= rect.top && y < rect.bottom })
        return index < 0 ? [harness.scroller] : [harness.blocks[index]!, harness.scroller]
      },
    })
  })
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).elementsFromPoint
    current.current = null
  })

  const current: { current: Harness | null } = { current: null }

  function setup(zoom: number, scrollTop: number, pointer?: { current: { x: number; y: number } | null }) {
    const view = render(<Fixture zoom={zoom} pointer={pointer} harness={current} />)
    current.current!.scroller.scrollTop = scrollTop
    return {
      zoomTo: (next: number) => {
        act(() => { view.rerender(<Fixture zoom={next} pointer={pointer} harness={current} />) })
      },
    }
  }

  it('버튼으로 배율을 바꾸면 화면 맨 위에 보이던 글이 맨 위에 그대로 있다', () => {
    // 100%: 덩어리 0 은 0~300, 덩어리 1 은 300~600. scrollTop 450 이면 맨 위는 덩어리 1 의 절반(150/300)
    const { zoomTo } = setup(100, 450)
    zoomTo(200)
    // 200%: 덩어리 1 은 600~1200 → 절반은 900. 그 자리가 화면 맨 위(0)에 오려면 scrollTop = 900
    expect(current.current!.scroller.scrollTop).toBeCloseTo(900, 3)
    zoomTo(50)
    // 50%: 덩어리 1 은 150~300 → 절반은 225
    expect(current.current!.scroller.scrollTop).toBeCloseTo(225, 3)
  })

  it('Ctrl+휠이면 포인터 아래의 글이 포인터 아래에 그대로 있다', () => {
    const pointer = { current: { x: 300, y: 100 } as { x: number; y: number } | null }
    const { zoomTo } = setup(100, 450, pointer)
    // 포인터 y=100 → 문서 y 550 → 덩어리 1 의 250/300 지점(fraction 5/6)
    zoomTo(200)
    // 200%: 덩어리 1 은 600~1200, 5/6 지점은 1100 → 화면 100 에 오려면 scrollTop = 1000
    expect(current.current!.scroller.scrollTop).toBeCloseTo(1000, 3)
    // 좌표는 한 번 쓰고 비운다(다음 버튼 조작이 옛 포인터를 쓰지 않는다)
    expect(pointer.current).toBeNull()
  })

  it('가로도 지킨다: Ctrl+휠이면 포인터 아래의 글 칸 안 자리가 같은 화면 x 에 그대로 있다', () => {
    const pointer = { current: { x: 300, y: 100 } as { x: number; y: number } | null }
    const { zoomTo } = setup(100, 450, pointer)
    // 글 칸 왼쪽 80, 포인터 x=300 → 칸 안 220px 지점. 200% 에서는 칸 왼쪽 136, 그 지점은 136 + 440 = 576 → 화면 300 에 오려면 scrollLeft = 276
    zoomTo(200)
    expect(current.current!.scroller.scrollLeft).toBeCloseTo(276, 3)
  })

  it('맨 위(여백)에서 배율을 바꿔도 맨 위에 머문다', () => {
    const { zoomTo } = setup(100, 0)
    zoomTo(250)
    expect(current.current!.scroller.scrollTop).toBeCloseTo(0, 3)
  })

  it('배율이 그대로면 스크롤을 건드리지 않는다', () => {
    const { zoomTo } = setup(100, 123)
    zoomTo(100)
    expect(current.current!.scroller.scrollTop).toBe(123)
  })
})
