import { useEffect } from 'react'
import { useStableCallback } from './useStableCallback'

/** 메뉴가 열려 있는 동안 Esc 로 닫는다. 그 Esc 는 뒤의 화면(선택 풀기 · 창 닫기)으로 가지 않는다 */
export function useEscapeToClose(open: boolean, onClose: () => void): void {
  const close = useStableCallback(onClose)
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, close])
}
