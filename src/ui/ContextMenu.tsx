import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { Check } from '@phosphor-icons/react'
import { fitMenuInViewport } from './fitMenu'
import { createPortal } from 'react-dom'
import './context-menu.css'
import { useStableCallback } from './useStableCallback'
import { useMenuKeyboard } from './useMenuKeyboard'

export interface ContextMenuItem {
  readonly key: string
  readonly icon: ReactNode
  readonly label: string
  readonly onSelect?: () => void
  readonly shortcut?: string
  readonly danger?: boolean
  readonly disabled?: boolean
  /** 지금 고른 것(칠해 둔다) */
  readonly current?: boolean
  /** 고르는 목록의 항목: 고른 것 끝에 체크 표시(true) · 안 고른 것은 빈 자리(false) */
  readonly check?: boolean
  /** 하나씩 켜고 끄는 항목(check 와 같이). 여럿 중 하나를 고르는 항목과 구별해 읽어 준다 */
  readonly toggle?: boolean
  readonly title?: string
}

/** 구분선 또는 안내 한 줄 */
export type ContextMenuEntry = ContextMenuItem | { readonly key: string; readonly separator: true } | { readonly key: string; readonly note: string }

/**
 * 문서 위에 뜨는 우클릭 메뉴(왼쪽 바 메뉴와 같은 꼴). 바깥을 누르거나 Esc·창 전환이면 닫힌다.
 * 창 끝에서 열면 창 안으로 들어오게 옮긴다.
 */
export function ContextMenu({ x, y, label, entries, onClose, autoFocus = false, anchor }: {
  readonly x: number
  readonly y: number
  readonly label: string
  readonly entries: readonly ContextMenuEntry[]
  readonly onClose: () => void
  /** 열리면 첫 항목(고른 항목)에 초점을 준다. 단추에서 여는 메뉴용(우클릭 메뉴는 글 쓰는 칸의 초점을 빼앗지 않는다) */
  readonly autoFocus?: boolean
  /** 메뉴를 연 단추: 그것을 누르는 것은 바깥 누름으로 치지 않는다(닫혔다가 그 누름으로 다시 열리지 않게) */
  readonly anchor?: RefObject<HTMLElement | null>
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    fitMenuInViewport(element)
  }, [x, y])
  const close = useStableCallback(() => onClose())
  // 초점이 메뉴 안에 있으면 ↑↓ · Home · End 로 옮기고 Tab 은 닫는다. Esc 는 연 곳으로 초점을 돌려준다
  const restoreFocus = useMenuKeyboard({ open: true, menuRef: ref, onClose: () => onClose(), autoFocus, capture: true })
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && (ref.current?.contains(event.target) || anchor?.current?.contains(event.target))) return
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('blur', close)
    }
  }, [close, anchor])
  return createPortal(
    <div ref={ref} className="app-context-menu" role="menu" aria-label={label} style={{ left: x, top: y }} onContextMenu={(event) => event.preventDefault()}>
      {entries.map((entry) => {
        if ('separator' in entry) return <hr key={entry.key} className="app-context-sep" />
        if ('note' in entry) return <p key={entry.key} className="app-context-note">{entry.note}</p>
        return (
          <button
            key={entry.key}
            type="button"
            role={entry.check === undefined ? 'menuitem' : entry.toggle === true ? 'menuitemcheckbox' : 'menuitemradio'}
            title={entry.title}
            disabled={entry.disabled}
            className={[entry.danger === true ? 'app-context-danger' : '', entry.current === true ? 'app-context-current' : ''].filter(Boolean).join(' ') || undefined}
            aria-checked={entry.check ?? entry.current}
            onClick={() => { if (autoFocus) restoreFocus(); onClose(); entry.onSelect?.() }}
          >
            <span className="app-context-icon" aria-hidden="true">{entry.icon}</span>
            <span className="app-context-label">{entry.label}</span>
            {entry.check === true ? <span className="app-context-check" aria-hidden="true"><Check size={13} weight="bold" /></span> : null}
            {entry.shortcut === undefined ? null : <kbd className="app-context-kbd">{entry.shortcut}</kbd>}
          </button>
        )
      })}
    </div>,
    document.body,
  )
}
