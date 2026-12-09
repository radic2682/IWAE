import { useEffect, type RefObject } from 'react'

/** 마우스가 올라와 있는 읽기 화면, 마지막으로 눌러 본 읽기 화면(키를 받을 곳을 가린다) */
let hoveredHost: HTMLElement | null = null
let pressedHost: HTMLElement | null = null

/** 키가 갈 읽기 화면: 마우스가 올라온 곳, 없으면 마지막으로 누른 곳 */
function activeHost(): HTMLElement | null {
  if (hoveredHost !== null && hoveredHost.isConnected) return hoveredHost
  if (pressedHost !== null && pressedHost.isConnected) return pressedHost
  return null
}

/** 글을 쓰거나 고르는 칸: 키를 빼앗지 않는다 */
const TEXT_CONTROL = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'
/** 방향키·Space 를 제 뜻으로 쓰는 위젯(메뉴·목록·탭·슬라이더 …) */
const KEY_WIDGET = '[role="menu"], [role="menubar"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="listbox"], [role="option"], [role="tablist"], [role="tab"], [role="slider"], [role="spinbutton"], [role="combobox"], [role="radiogroup"], [role="tree"], [role="grid"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog'
/** 눌러서 쓰는 것: Space 는 누름이다(굴리지 않는다) */
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="link"], [role="checkbox"], [role="switch"]'
/** 떠 있는 창·메뉴: 열려 있는 동안은 읽기 화면이 키를 받지 않는다 */
const OPEN_OVERLAY = 'dialog[open], [aria-modal="true"], [role="menu"], [role="dialog"], [role="alertdialog"]'

const ARROW_STEP = 40

/** 이 키로 갈 스크롤 값. 굴리는 키가 아니면 null */
function targetTop(event: KeyboardEvent, article: HTMLElement): { readonly top: number; readonly smooth: boolean } | null {
  const page = Math.max(article.clientHeight * 0.875, 40)
  const max = Math.max(article.scrollHeight - article.clientHeight, 0)
  const now = article.scrollTop
  const clamp = (value: number) => Math.min(Math.max(value, 0), max)
  switch (event.key) {
    case 'ArrowDown': return event.shiftKey ? null : { top: clamp(now + ARROW_STEP), smooth: false }
    case 'ArrowUp': return event.shiftKey ? null : { top: clamp(now - ARROW_STEP), smooth: false }
    case 'PageDown': return event.shiftKey ? null : { top: clamp(now + page), smooth: true }
    case 'PageUp': return event.shiftKey ? null : { top: clamp(now - page), smooth: true }
    case ' ': return { top: clamp(now + (event.shiftKey ? -page : page)), smooth: true }
    case 'Home': return event.shiftKey ? null : { top: 0, smooth: true }
    case 'End': return event.shiftKey ? null : { top: max, smooth: true }
    default: return null
  }
}

/**
 * Markdown 읽기 화면을 키보드로 굴린다(방향키·PageUp/PageDown·Space/Shift+Space·Home/End).
 * 스크롤 상자(article)에 포커스가 가지 않는 한 브라우저는 이 키로 아무것도 굴리지 않으므로(포커스가 body 나 아래쪽 버튼에 있을 때)
 * 앱이 직접 굴린다. PDF 읽기 화면처럼 글을 읽는 동안 늘 키가 듣는다.
 *
 * 키를 받는 곳: 읽기 화면 안, 아무 데도 포커스가 없을 때(body)의 마우스가 올라온(없으면 마지막으로 누른) 읽기 화면,
 * 같은 칸 아래쪽의 평범한 버튼(− + 같은 막대 단추를 누른 직후).
 * 받지 않는 곳: 글 쓰는 칸·메뉴·창·노트 등 그 밖의 모든 곳, 다른 코드가 이미 처리한(preventDefault) 키, Ctrl/Alt/Meta 조합.
 */
export function useReaderScrollKeys(hostRef: RefObject<HTMLElement | null>, articleRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const host = hostRef.current
    if (host === null) return undefined
    const enter = () => { hoveredHost = host }
    const leave = () => { if (hoveredHost === host) hoveredHost = null }
    const press = () => { pressedHost = host }
    host.addEventListener('pointerenter', enter)
    host.addEventListener('pointerleave', leave)
    host.addEventListener('pointerdown', press, true)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      const article = articleRef.current
      if (article === null) return
      const target = event.target instanceof Element ? event.target : null
      const bare = target === null || target === document.body || target === document.documentElement
      if (!bare) {
        if (target.closest(TEXT_CONTROL) !== null || target.closest(KEY_WIDGET) !== null) return
        // 눌러 쓰는 것에서의 Space 는 누름이다
        if (event.key === ' ' && target.closest(PRESSABLE) !== null) return
        if (!host.contains(target)) {
          // 읽기 화면 밖: 같은 칸 아래쪽의 평범한 버튼만(− + 를 누른 직후). 다른 칸·사이드바·노트 칸은 건드리지 않는다
          if (target.closest('button') === null) return
          const pane = target.closest('.pane-doc')
          if (pane === null || !pane.contains(host) || activeHost() !== host) return
        }
      } else if (activeHost() !== host) return
      if (document.querySelector(OPEN_OVERLAY) !== null) return
      // 종이가 창보다 넓어 가로로 굴러갈 때만 좌우 방향키가 굴린다(PDF 처럼)
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.shiftKey) {
        if (article.scrollWidth <= article.clientWidth + 1) return
        event.preventDefault()
        article.scrollLeft += event.key === 'ArrowRight' ? ARROW_STEP : -ARROW_STEP
        return
      }
      const next = targetTop(event, article)
      if (next === null) return
      event.preventDefault()
      if (next.smooth) article.scrollTo({ top: next.top, behavior: 'smooth' })
      else article.scrollTop = next.top
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      host.removeEventListener('pointerenter', enter)
      host.removeEventListener('pointerleave', leave)
      host.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', onKeyDown)
      if (hoveredHost === host) hoveredHost = null
      if (pressedHost === host) pressedHost = null
    }
    // ref 는 바뀌지 않는다: 한 번만 단다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
