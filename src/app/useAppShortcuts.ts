import { useEffect, useRef } from 'react'
import { resolveAppShortcut, type AppShortcut } from '../core/keyboardShortcuts'
import { getShortcutDef } from '../core/shortcutRegistry'
import { modalDialogOpen } from '../ui/modalOpen'

export type AppShortcutActions = Partial<Record<AppShortcut, () => void>>

/** 모달이 떠 있어도 받는 키: 떠 있는 것을 스스로 여닫는 것들뿐이다(팔레트·단축키 창·Esc) */
const MODAL_SHORTCUTS: ReadonlySet<AppShortcut> = new Set<AppShortcut>(['commandPalette', 'showShortcuts', 'escape'])

/** `scope` 가 false 를 돌려주면 이 묶음은 키를 받지 않는다(여러 곳이 같은 문서에 등록할 때 제 칸에서만 먹게 한다) */
export function useAppShortcuts(actions: AppShortcutActions, scope?: () => boolean): void {
  const actionsRef = useRef(actions)
  actionsRef.current = actions
  const scopeRef = useRef(scope)
  scopeRef.current = scope

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const shortcut = resolveAppShortcut(event)
      if (shortcut === null) return
      if (scopeRef.current !== undefined && !scopeRef.current()) return
      const action = actionsRef.current[shortcut]
      if (action === undefined) return
      // 모달(설정·확인 창 …)이 떠 있으면 뒤의 탭·칸·되돌리기를 건드리지 않는다. 앱 키면 웹뷰의 기본 동작(인쇄·찾기)도 막고, 복사 같은 편집 키는 모달의 글에 맡긴다
      if (!MODAL_SHORTCUTS.has(shortcut) && modalDialogOpen()) {
        if (getShortcutDef(shortcut)?.scope === 'app') event.preventDefault()
        return
      }
      event.preventDefault()
      action()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])
}
