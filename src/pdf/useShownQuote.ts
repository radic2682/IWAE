import { useEffect } from 'react'
import { letterKeyOf } from '../core/letterKey'
import { announceAction } from '../app/actionFeedback'
import { t } from '../i18n'
import { showQuote } from './shownQuote'

/**
 * 고른 글을 Ctrl+F 가 읽게 올려 두고, Ctrl+C 로 복사하게 한다.
 * 글을 고르면 새 메모 칸이 포커스를 가져가 브라우저 선택이 사라지므로 기본 복사로는 아무것도 복사되지 않는다.
 * 다른 칸에서 따로 고른 글이 있으면 그쪽을 둔다. 빈 글이면 아무것도 하지 않는다
 */
export function useShownQuote(quote: string): void {
  useEffect(() => {
    if (quote.trim() === '') return
    const hide = showQuote(quote)
    const copyShown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || letterKeyOf(event) !== 'c') return
      const active = document.activeElement
      if ((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
        && active.selectionStart !== active.selectionEnd) return
      const own = window.getSelection()
      if (own !== null && !own.isCollapsed && own.toString().trim() !== '') return
      event.preventDefault()
      void navigator.clipboard?.writeText(quote)
      announceAction(t('복사했습니다'))
    }
    window.addEventListener('keydown', copyShown, true)
    return () => {
      hide()
      window.removeEventListener('keydown', copyShown, true)
    }
  }, [quote])
}
