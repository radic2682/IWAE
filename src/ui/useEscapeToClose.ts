import { useEffect } from 'react'
import { useStableCallback } from './useStableCallback'

/** 열려 있는 것들(연 순서). 겹쳐 떠 있으면 Esc 한 번에 맨 나중에 연 것만 닫는다 */
const opened: (() => void)[] = []

function onKey(event: KeyboardEvent) {
  // 한글을 조합하는 중의 Esc 는 조합을 끝내는 키다
  if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
  const close = opened.at(-1)
  if (close === undefined) return
  event.preventDefault()
  event.stopImmediatePropagation()
  close()
}

/**
 * 메뉴 · 팔레트가 열려 있는 동안 Esc 로 닫는다. 그 Esc 는 뒤의 화면(선택 풀기 · 창 닫기)으로 가지 않는다.
 * 서식 줄의 팔레트는 초점을 글 쓰는 칸에 둔 채 열리므로, 여기서 먹지 않으면 같은 Esc 가 쓰던 글까지 버린다.
 */
export function useEscapeToClose(open: boolean, onClose: () => void): void {
  const close = useStableCallback(onClose)
  useEffect(() => {
    if (!open) return undefined
    const entry = () => close()
    if (opened.length === 0) window.addEventListener('keydown', onKey, true)
    opened.push(entry)
    return () => {
      opened.splice(opened.indexOf(entry), 1)
      if (opened.length === 0) window.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])
}
