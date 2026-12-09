import { useLayoutEffect, useRef, type MutableRefObject, type RefObject } from 'react'

/** 배율이 바뀌기 전에 붙잡아 둔 자리: 보던 글 덩어리와 그 안의 비율, 그리고 화면에서 있던 높이 */
interface Anchor {
  readonly element: Element
  /** 덩어리 안에서 붙잡은 높이의 비율(0 = 맨 위, 1 = 맨 아래) */
  readonly fraction: number
  /** 덩어리 밖(여백)을 붙잡았을 때 가장자리에서 떨어진 px(덩어리 안이면 0) */
  readonly outside: number
  /** 붙잡은 점의 화면 y(client 좌표) */
  readonly viewportY: number
  /** 가로: 붙잡은 점의 화면 x(client 좌표)와, 글 칸(첫 덩어리) 왼쪽에서 떨어진 거리(배율 1 의 px). 종이가 배율 그대로 커지므로 이 값은 배율과 상관없다 */
  readonly viewportX: number
  readonly columnOffset: number
}

/** 글 흐름 안의 덩어리(줄 안 요소가 아닌 것)까지 올라간다. 줄 안 요소는 줄바꿈으로 높이·위치가 크게 달라진다 */
function blockOf(element: Element, root: Element): Element {
  let current: Element = element
  while (current !== root && current.parentElement !== null) {
    const display = getComputedStyle(current).display
    if (display !== 'inline' && display !== 'contents') return current
    current = current.parentElement
  }
  return current
}

/** 스크롤 상자 안에서 이 높이(clientY)에 있는 덩어리를 찾는다. 가장자리 여백이면 가까운 덩어리 */
function anchorAt(scroller: HTMLElement, clientY: number, clientX: number | null, oldScale: number): Anchor | null {
  const box = scroller.getBoundingClientRect()
  const y = Math.min(Math.max(clientY, box.top), box.bottom - 1)
  // 가로는 글 가운데로 본다(여백을 잡으면 스크롤 상자 자신이 잡힌다)
  const probeX = clientX !== null && clientX >= box.left && clientX < box.right ? clientX : box.left + box.width / 2
  let hit: Element | null = null
  const probe = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(probeX, y) : []
  for (const candidate of probe) {
    if (candidate !== scroller && scroller.contains(candidate)) { hit = candidate; break }
  }
  if (hit === null) {
    // 점이 빈 여백이면 직접 내용을 훑어 그 높이를 지나는 덩어리를 고른다(가장 가까운 것)
    let best: { element: Element; gap: number } | null = null
    for (const child of Array.from(scroller.children)) {
      const rect = child.getBoundingClientRect()
      if (rect.height <= 0) continue
      const gap = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0
      if (best === null || gap < best.gap) best = { element: child, gap }
    }
    hit = best?.element ?? null
  }
  if (hit === null) return null
  const element = blockOf(hit, scroller)
  const rect = element.getBoundingClientRect()
  if (rect.height <= 0) return null
  const column = scroller.firstElementChild?.getBoundingClientRect()
  const base = { viewportY: y, viewportX: probeX, columnOffset: column === undefined ? 0 : (probeX - column.left) / oldScale }
  if (y < rect.top) return { element, fraction: 0, outside: y - rect.top, ...base }
  if (y > rect.bottom) return { element, fraction: 1, outside: y - rect.bottom, ...base }
  return { element, fraction: (y - rect.top) / rect.height, outside: 0, ...base }
}

/**
 * 배율을 바꿔도 보던 자리를 지킨다. 배율은 글 폭에 맞춰 줄바꿈을 바꾸므로(스크롤 값만 비례로 옮기면 어긋난다)
 * 보던 글 덩어리와 그 안의 비율을 기억했다가, 새 배율로 배치된 뒤 그 덩어리가 같은 화면 높이에 오게 스크롤을 옮긴다.
 *
 * - 마우스(Ctrl+휠): 포인터 아래의 글이 포인터 아래에 그대로 있다. 휠을 처리한 곳이 pointerRef 에 좌표를 넣는다
 * - 버튼·키·% 칸·1:1·폭 맞춤: 화면 맨 위에 보이던 글이 맨 위에 그대로 있다
 *
 * 배율이 렌더에서 바뀐 것을 알아챈 그 렌더에서(DOM 이 아직 옛 배율일 때) 자리를 잡고, 커밋 직후 레이아웃 효과에서 되돌린다.
 */
export function useZoomAnchor(
  scrollRef: RefObject<HTMLElement | null>,
  zoom: number,
  pointerRef?: MutableRefObject<{ readonly x: number; readonly y: number } | null>,
): void {
  const seenZoom = useRef(zoom)
  const anchorRef = useRef<Anchor | null>(null)
  if (seenZoom.current !== zoom) {
    // 렌더 중이지만 DOM 은 아직 옛 배율이다. 같은 값으로 다시 렌더돼도(StrictMode) 한 번만 잡는다
    const oldScale = Math.max(seenZoom.current, 1) / 100
    seenZoom.current = zoom
    const scroller = scrollRef.current
    anchorRef.current = null
    if (scroller !== null && scroller.isConnected) {
      const pointer = pointerRef?.current ?? null
      if (pointerRef !== undefined) pointerRef.current = null
      anchorRef.current = pointer === null
        ? anchorAt(scroller, scroller.getBoundingClientRect().top, null, oldScale)
        : anchorAt(scroller, pointer.y, pointer.x, oldScale)
    }
  }
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    anchorRef.current = null
    const scroller = scrollRef.current
    if (anchor === null || scroller === null || !anchor.element.isConnected || !scroller.contains(anchor.element)) return
    const rect = anchor.element.getBoundingClientRect()
    const now = rect.top + anchor.fraction * rect.height + anchor.outside
    const delta = now - anchor.viewportY
    if (Math.abs(delta) >= 0.5) scroller.scrollTop += delta
    // 가로: 종이가 배율대로 커지므로 글 칸 안의 같은 자리가 같은 화면 x 에 오게 옮긴다(종이가 창보다 좁으면 옮길 데가 없어 그대로)
    const column = scroller.firstElementChild?.getBoundingClientRect()
    if (column !== undefined) {
      const deltaX = column.left + anchor.columnOffset * zoom / 100 - anchor.viewportX
      if (Math.abs(deltaX) >= 0.5) scroller.scrollLeft += deltaX
    }
    // scrollRef 는 바뀌지 않는 ref 다. 배율이 바뀐 커밋마다 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom])
}
