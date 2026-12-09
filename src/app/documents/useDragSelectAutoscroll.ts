import { useEffect, type RefObject } from 'react'

/** 가장자리 안쪽 이만큼부터 굴리기 시작한다 */
const EDGE_BAND = 24
/** 가장 빠른 속도(px/초) */
const MAX_SPEED = 700
/** 가장자리 안쪽·바깥으로 1px 만큼 갈 때마다 더하는 속도(px/초) */
const SPEED_PER_PX = 12

/**
 * 글을 끌어 고르는 동안 가장자리 가까이에서 굴릴 속도(px/초, 위쪽이면 음수). 가장자리 안쪽 띠에 들어서야 굴리기 시작하고 멀어질수록 빨라진다
 * (브라우저 기본은 프레임마다 18px 쯤으로 아주 빠르고, 포인터가 칸을 벗어나면 끝까지 날아간다)
 */
export function dragScrollSpeed(pointerY: number, top: number, bottom: number): number {
  if (pointerY < top + EDGE_BAND) return -Math.min((top + EDGE_BAND - pointerY) * SPEED_PER_PX, MAX_SPEED)
  if (pointerY > bottom - EDGE_BAND) return Math.min((pointerY - (bottom - EDGE_BAND)) * SPEED_PER_PX, MAX_SPEED)
  return 0
}

/**
 * 글을 끌어 고를 때 읽기 화면이 제멋대로 날아가지 않게 한다.
 * 누르는 동안 브라우저의 자동 굴림을 끄고(overflow 를 잠시 hidden) 앱이 알맞은 속도로 굴리며 고른 끝을 따라가게 한다.
 * 포인터가 화면 밖(아래 막대·옆 칸)에 가도 가장자리 속도를 넘지 않는다.
 */
export function useDragSelectAutoscroll(articleRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const article = articleRef.current
    if (article === null || !enabled) return undefined
    let pointer: { x: number; y: number } | null = null
    let frame = 0
    let last = 0
    const stopLoop = () => { if (frame !== 0) cancelAnimationFrame(frame); frame = 0 }
    const finish = () => {
      stopLoop()
      pointer = null
      article.style.overflowY = ''
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', finish, true)
      window.removeEventListener('pointercancel', finish, true)
      window.removeEventListener('blur', finish)
    }
    const tick = (now: number) => {
      frame = 0
      if (pointer === null) return
      const box = article.getBoundingClientRect()
      const speed = dragScrollSpeed(pointer.y, box.top, box.bottom)
      const elapsed = last === 0 ? 16 : Math.min(now - last, 50)
      last = now
      // 가로로 굴러가는 종이(창보다 넓을 때): 왼쪽·오른쪽 가장자리에서도 같은 규칙으로 굴린다
      const speedX = article.scrollWidth > article.clientWidth + 1 ? dragScrollSpeed(pointer.x, box.left, box.right) : 0
      if (speed !== 0 || speedX !== 0) {
        const beforeTop = article.scrollTop
        const beforeLeft = article.scrollLeft
        article.scrollTop = beforeTop + speed * elapsed / 1000
        article.scrollLeft = beforeLeft + speedX * elapsed / 1000
        if (article.scrollTop !== beforeTop || article.scrollLeft !== beforeLeft) extendSelection(article, pointer.x, pointer.y, box)
      }
      frame = requestAnimationFrame(tick)
    }
    const move = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
      if (frame === 0) { last = 0; frame = requestAnimationFrame(tick) }
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pointer !== null) return
      // 글이 아닌 곳(스크롤 막대 같은 것)에서 시작한 끌기는 건드리지 않는다
      if (!(event.target instanceof Node) || !article.contains(event.target)) return
      pointer = { x: event.clientX, y: event.clientY }
      article.style.overflowY = 'hidden'
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', finish, true)
      window.addEventListener('pointercancel', finish, true)
      window.addEventListener('blur', finish)
    }
    article.addEventListener('pointerdown', down)
    return () => {
      article.removeEventListener('pointerdown', down)
      finish()
    }
  }, [articleRef, enabled])
}

/** 굴린 뒤 고른 끝을 포인터가 가리키는 글자로 옮긴다(포인터가 칸 밖이면 가까운 안쪽 글자) */
function extendSelection(article: HTMLElement, x: number, y: number, box: DOMRect): void {
  const selection = window.getSelection()
  if (selection === null || selection.rangeCount === 0 || typeof document.caretRangeFromPoint !== 'function') return
  const range = document.caretRangeFromPoint(
    Math.min(Math.max(x, box.left + 4), box.right - 4),
    Math.min(Math.max(y, box.top + 4), box.bottom - 4),
  )
  if (range === null || !article.contains(range.startContainer)) return
  selection.extend(range.startContainer, range.startOffset)
}
