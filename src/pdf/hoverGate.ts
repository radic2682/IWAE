/**
 * 스크롤하는 동안에는 카드들이 가만히 있는 포인터 밑을 지나가 「올린 카드」가 프레임마다 바뀐다.
 * 그때마다 상태를 바꾸면 노트 전체를 다시 그리므로, 스크롤이 멈춘 뒤에 마지막 것만 알린다(그동안의 올림 표시는 CSS :hover 가 한다).
 * 포인터는 하나라서 앱 전체가 이 문 하나를 함께 쓴다.
 */
export const HOVER_AFTER_SCROLL_MS = 120

let listening = false
let scrolledAt = Number.NEGATIVE_INFINITY
let timer = 0
let pending: (() => void) | null = null

function settle(): void {
  const left = scrolledAt + HOVER_AFTER_SCROLL_MS - performance.now()
  if (left > 0) {
    timer = window.setTimeout(settle, left)
    return
  }
  timer = 0
  const apply = pending
  pending = null
  apply?.()
}

/** 스크롤을 지켜보기 시작한다. 여러 번 불러도 한 번만 건다 */
export function watchHoverScroll(): void {
  if (listening) return
  listening = true
  document.addEventListener('scroll', () => {
    scrolledAt = performance.now()
    if (timer === 0) timer = window.setTimeout(settle, HOVER_AFTER_SCROLL_MS)
  }, { capture: true, passive: true })
}

/** 지금 바로, 스크롤 중이면 멈춘 뒤에 apply 를 부른다. 기다리는 동안 새로 부르면 앞의 것은 버린다 */
export function afterHoverScroll(apply: () => void): void {
  if (timer === 0) apply()
  else pending = apply
}

/** 기다리던 것을 버린다(포커스로 카드를 켰을 때 등) */
export function dropPendingHover(): void {
  pending = null
}
