import { useRef, useState, type ReactNode } from 'react'
import { ContextMenu, type ContextMenuEntry } from './ContextMenu'
import { PenCaretIcon } from './icons/toolIcons'

/** 도구줄의 메뉴 단추: 그림 + 이름 + 꼬리표. 누르면 아래로 이름 붙은 메뉴가 펼쳐지고, 다시 누르면 닫힌다 */
export function ToolbarMenuButton({ icon, label, title, entries, buttonClassName, on = false, iconOnly = false }: {
  readonly icon: ReactNode
  readonly label: string
  readonly title: string
  /** 항목. 메뉴를 연 단추가 필요한 항목(또 다른 창을 여는 것)은 단추를 받아 만든다 */
  readonly entries: readonly ContextMenuEntry[] | ((button: () => HTMLElement | null) => readonly ContextMenuEntry[])
  readonly buttonClassName: string
  /** 메뉴 안에 켜 둔 것이 있음을 단추에 점으로 알린다 */
  readonly on?: boolean
  /** 이름 · 꼬리표 없이 그림만(「⋯」) */
  readonly iconOnly?: boolean
}) {
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null)
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`${buttonClassName}${iconOnly ? '' : ' tb-named'}${on ? ' tb-toggle-on' : ''}`}
        aria-label={label}
        title={title}
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setPlace(place === null ? { x: rect.left, y: rect.bottom + 6 } : null)
        }}
      >
        {icon}
        {iconOnly ? null : <span className="tb-name">{label}</span>}
        {iconOnly ? null : <PenCaretIcon size={10} className="tb-caret" />}
      </button>
      {place === null ? null : (
        <ContextMenu
          x={place.x}
          y={place.y}
          label={label}
          autoFocus
          anchor={buttonRef}
          onClose={() => setPlace(null)}
          entries={typeof entries === 'function' ? entries(() => buttonRef.current) : entries}
        />
      )}
    </>
  )
}
