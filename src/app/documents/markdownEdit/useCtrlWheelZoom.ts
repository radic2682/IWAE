import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react'

/** Ctrl+휠 한 칸의 배율 변화(읽기 화면과 같다) */
export function wheelZoomTarget(zoom: number, deltaY: number): number {
  return Math.min(Math.max(Math.round(zoom * (deltaY < 0 ? 1.1 : 1 / 1.1)), 50), 300)
}

/**
 * 고치는 칸 위의 Ctrl+휠로 Markdown 배율을 바꾼다(읽기 화면과 같은 규칙). 브라우저 확대로 넘어가지 않게 passive 가 아닌 듣개를 쓴다.
 * 포인터 아래의 글이 그대로 있도록 좌표를 pointerRef 에 남긴다(useZoomAnchor 가 읽는다).
 */
export function useCtrlWheelZoom(
  hostRef: RefObject<HTMLElement | null>,
  zoom: number,
  onZoomChange: ((value: number) => void) | undefined,
  pointerRef: MutableRefObject<{ readonly x: number; readonly y: number } | null>,
): void {
  const latest = useRef({ zoom, onZoomChange })
  latest.current = { zoom, onZoomChange }
  useEffect(() => {
    const host = hostRef.current
    if (host === null) return undefined
    const onWheel = (event: WheelEvent) => {
      const { zoom: current, onZoomChange: change } = latest.current
      if (!event.ctrlKey || change === undefined) return
      event.preventDefault()
      pointerRef.current = { x: event.clientX, y: event.clientY }
      change(wheelZoomTarget(current, event.deltaY))
    }
    host.addEventListener('wheel', onWheel, { passive: false })
    return () => host.removeEventListener('wheel', onWheel)
  }, [hostRef, pointerRef])
}
