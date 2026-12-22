import { useLayoutEffect, type RefObject } from 'react'

const GAP = 8

/** 요소가 칸(.pane-body)의 오른쪽 밖으로 나간 만큼 왼쪽으로 당긴다. 왼쪽 밖으로는 나가지 않는다 */
export function keepInPane(element: HTMLElement): void {
  element.style.marginLeft = ''
  const pane = element.closest('.pane-body')?.getBoundingClientRect()
  if (pane === undefined) return
  const box = element.getBoundingClientRect()
  const pull = Math.min(box.right - (pane.right - GAP), box.left - (pane.left + GAP))
  if (pull > 0) element.style.marginLeft = `${-pull}px`
}

/** 고른 글 옆에 뜨는 막대가 칸 밖에서 잘리지 않게 한다. place 는 막대 자리가 바뀌면 달라지는 값(막대가 없으면 null) */
export function useKeepInPane(ref: RefObject<HTMLElement | null>, place: string | null): void {
  useLayoutEffect(() => {
    const element = ref.current
    if (place === null || element === null) return
    keepInPane(element)
    // 번역 카드가 열리면 폭이 달라진다
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => keepInPane(element))
    observer.observe(element)
    return () => observer.disconnect()
  }, [place, ref])
}
