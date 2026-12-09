import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

/** 화면 좌표의 네모(getBoundingClientRect 와 같은 뜻) */
export interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface FloatPlacement {
  readonly left: number
  readonly top: number
  readonly placement: 'above' | 'below'
}

const MARGIN = 6

/**
 * 떠 있는 상자를 기준 네모(anchor) 곁에 놓는다. 위쪽을 먼저 보고 모자라면 아래로 뒤집으며, 늘 bounds(칸) 안에 머문다.
 * align 'center' 는 기준의 가운데, 'start' 는 기준의 왼쪽 끝에 맞춘다.
 */
export function placeFloat(
  anchor: Box,
  size: { readonly width: number; readonly height: number },
  bounds: Box,
  options: { readonly prefer?: 'above' | 'below'; readonly gap?: number; readonly align?: 'center' | 'start' } = {},
): FloatPlacement {
  const gap = options.gap ?? 8
  const above = anchor.top - gap - size.height
  const below = anchor.bottom + gap
  const fitsAbove = above >= bounds.top + MARGIN
  const fitsBelow = below + size.height <= bounds.bottom - MARGIN
  const placement: 'above' | 'below' = (options.prefer ?? 'above') === 'above' ? (fitsAbove || !fitsBelow ? 'above' : 'below') : (fitsBelow || !fitsAbove ? 'below' : 'above')
  const rawTop = placement === 'above' ? above : below
  const rawLeft = options.align === 'start' ? anchor.left : (anchor.left + anchor.right) / 2 - size.width / 2
  const maxLeft = Math.max(bounds.left + MARGIN, bounds.right - MARGIN - size.width)
  const maxTop = Math.max(bounds.top + MARGIN, bounds.bottom - MARGIN - size.height)
  return {
    left: Math.round(Math.min(Math.max(rawLeft, bounds.left + MARGIN), maxLeft)),
    top: Math.round(Math.min(Math.max(rawTop, bounds.top + MARGIN), maxTop)),
    placement,
  }
}

/** 기준 네모가 칸(bounds) 밖으로 완전히 나갔는가(스크롤로 사라진 자리 → 상자를 닫는다) */
export function isOutside(anchor: Box, bounds: Box): boolean {
  return anchor.bottom < bounds.top || anchor.top > bounds.bottom || anchor.right < bounds.left || anchor.left > bounds.right
}

/**
 * 떠 있는 상자의 위치 훅. 먼저 숨겨 둔 채 크기를 재고, 재자마자 자리를 잡아 보인다(깜박임 없이).
 * anchor 가 null 이면 그리지 않는 쪽(주인이 상자를 안 그린다).
 */
export function useFloat(
  anchor: Box | null,
  bounds: RefObject<HTMLElement | null>,
  options: { readonly prefer?: 'above' | 'below'; readonly gap?: number; readonly align?: 'center' | 'start' } = {},
): { readonly ref: RefObject<HTMLDivElement | null>; readonly style: CSSProperties; readonly placement: 'above' | 'below' } {
  const ref = useRef<HTMLDivElement | null>(null)
  const [placed, setPlaced] = useState<FloatPlacement | null>(null)
  const prefer = options.prefer
  const gap = options.gap
  const align = options.align
  const left = anchor?.left
  const top = anchor?.top
  const right = anchor?.right
  const bottom = anchor?.bottom
  useLayoutEffect(() => {
    const element = ref.current
    const host = bounds.current
    if (anchor === null || element === null || host === null) { setPlaced(null); return }
    const hostRect = host.getBoundingClientRect()
    const next = placeFloat(anchor, { width: element.offsetWidth, height: element.offsetHeight }, hostRect, { prefer, gap, align })
    setPlaced((current) => (current !== null && current.left === next.left && current.top === next.top && current.placement === next.placement ? current : next))
  }, [left, top, right, bottom, prefer, gap, align, anchor === null])
  return {
    ref,
    placement: placed?.placement ?? 'above',
    style: placed === null ? { left: 0, top: 0, visibility: 'hidden' } : { left: placed.left, top: placed.top },
  }
}
