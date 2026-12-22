import { useEffect, useRef } from 'react'
import { letterKeyOf } from '../../../core/letterKey'

/**
 * Ctrl+E: 읽기 ↔ 마지막으로 쓴 고치는 방식. 글 쓰는 칸 안에서도 받으려고 창에서 먼저(캡처) 받고, 다른 곳으로는 넘기지 않는다.
 * active 는 마지막으로 만진 Markdown 문서 칸일 때만 켠다.
 */
export function useViewToggleKey(active: boolean, toggle: () => void): void {
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    if (!active) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || letterKeyOf(event) !== 'e') return
      event.preventDefault()
      event.stopPropagation()
      toggleRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active])
}
