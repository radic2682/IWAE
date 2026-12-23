import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import {
  CaretDown,
  DotsSixVertical,
  ImagesSquare, MagnifyingGlass,
  ListBullets,
  PushPin,
  SidebarSimple,
  TreeStructure,
  Toolbox,
} from '@phosphor-icons/react'
import { closeWindow } from '../bridge/window'
import { WindowControls } from './WindowControls'
import { AppMenu, type AppMenuGroups } from './AppMenu'
import { SessionMenu, type SessionMenuActions } from './workspace/SessionMenu'
import { ScreenTabs, type ScreenTabItem, type ScreenTemplateItem } from './workspace/ScreenTabs'
import { isMacPlatform } from '../core/platform'
import { useContext } from 'react'
import { Translate } from '@phosphor-icons/react'
import { TranslatorContext } from './translation/translatorContext'
import { toggleTranslatorWindow, useTranslatorWindow } from './translation/translatorPanelState'
import { FilePdf, NotePencil } from '@phosphor-icons/react'
import { DocumentFormatIcon } from './documents/DocumentFormatIcon'
import { documentFormatLabel } from '../core/documentFormat'
import { useToolbarClusterOutline, type ToolbarOwner } from './topBarToolbar'
import { useToolbarFloat } from './toolbarFloat'
import { MemoLinkChip, type TopBarMemoLink } from './notes/MemoLinkChip'
import '../ui/screens.css'
import { t } from '../i18n'

/** 붙어 있는 도구줄 자리가 이보다 좁으면 이어진 노트 칩을 감춘다(px) */
export const MEMO_LINK_MIN_HOST_PX = 420

/** element 의 너비가 min 이상인가(또는 always 면 늘 참). 잴 수 없으면(시험 · 단독) 참 */
function useWideEnough(ref: RefObject<HTMLElement | null>, min: number, always: boolean): boolean {
  const [wide, setWide] = useState(true)
  useLayoutEffect(() => {
    const element = ref.current
    if (always || element === null) { setWide(true); return undefined }
    const measure = () => { const width = element.getBoundingClientRect().width; setWide(width === 0 || width >= min) }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, min, always])
  return wide
}

/** 주인 칩의 접근성 이름: 「칸 2 · PDF 도구」 · 「떠 있는 칸 · Markdown 도구」(색 점 · 숫자 · 아이콘은 눈으로만 읽히므로) */
export function ownerLabel(owner: ToolbarOwner): string {
  const pane = owner.number === null ? t('떠 있는 칸') : t('칸 {n}', { n: owner.number })
  if (owner.kind === 'markdown' && owner.format !== undefined) return t('{pane} · {format} 도구', { pane, format: documentFormatLabel(owner.format) })
  return owner.kind === 'markdown' ? t('{pane} · Markdown 도구', { pane }) : owner.kind === 'memoNote' ? t('{pane} · 노트 도구', { pane }) : t('{pane} · PDF 도구', { pane })
}

export type SidebarMode = 'library' | 'thumbnails' | 'outline' | 'tools' | 'search'

interface TopBarProps {
  sidebarCollapsed: boolean
  sidebarVisible?: boolean
  onToggleSidebar: () => void
  sidebarMode: SidebarMode
  onSidebarModeChange: (mode: SidebarMode) => void
  /** 「이 문서에서 찾기」에 지금 걸린 키(없으면 표기하지 않는다) */
  searchShortcut?: string
  sidebarPx: number
  onCloseWindow?: () => void
  /** 로고 메뉴의 항목들(인쇄·화면·설정 …). 주면 맨 왼쪽에 로고 메뉴 단추가 나온다 */
  appMenu?: AppMenuGroups
  /** 사이드바 접기·펴기 단추를 숨긴다(왼쪽 바가 없는 떼어 낸 창) */
  hideSidebarToggle?: boolean
  /** 세션 이름(「세션 이름 ▾」 단추) */
  sessionName?: string
  /** 세션 메뉴의 동작들. 없으면(떼어 낸 창 · 새 창) 메뉴는 이름만 보이고 열리지 않는다 */
  sessionActions?: SessionMenuActions
  /** 메인 창이 아닌 앱 창의 이름(B · C …). 있으면 세션 이름 곁에 「앱 창 B」 로 보인다 */
  clientLabel?: string
  /** 화면 탭(0 읽기 · 1 비교 …). 없으면(떼어 낸 창) 화면 줄을 그리지 않는다 */
  screens?: {
    readonly items: readonly ScreenTabItem[]
    readonly activeId: string
    readonly lastId: string | null
    readonly templates: readonly ScreenTemplateItem[]
    readonly onSelect: (id: string) => void
    readonly onRename: (id: string, name: string) => void
    readonly onReorder: (id: string, toIndex: number) => void
    readonly onClose: (id: string) => void
    readonly onNew: (templateId: string) => void
  }
  /** 도구줄 자리(화면 탭과 창 단추 사이)의 요소를 App 에 알린다. 지금 만지는 칸의 도구줄이 포털로 여기에 그려진다(topBarToolbar.tsx) */
  toolbarSlotRef?: (element: HTMLElement | null) => void
  /** 맨 위 줄 안의 짧은 상태 칩 자리(접두키 대기). 도구줄 묶음 뒤 남는 자리에 놓여 아무것도 밀지 않는다 */
  statusChip?: React.ReactNode
  /** 도구줄을 가진 칸이 만지는 칸일 때 그 주인: 색 점 · 칸 번호 · 문서 종류 아이콘 칩이 도구줄 앞에 붙는다(어느 칸의 도구인지 보이게). 없으면(빈 칸 · 캔버스) 칩도 구분선도 없다 */
  toolbarOwner?: ToolbarOwner | null
  /** 주인 칩 뒤의 「→ 노트 칩」: 이 문서 칸의 새 메모가 가는 노트 칸. 없으면 그리지 않는다 */
  memoLink?: TopBarMemoLink | null
  /** 떠 있는 도구줄 카드 아래 칸(서식 띠가 한 카드의 아래 줄로 들어오는 자리)의 요소를 App 에 알린다. 떠 있을 때만 요소가 있고 아니면 null */
  stripSlotRef?: (element: HTMLElement | null) => void
}

/**
 * 프레임리스 제목줄(설계 3): 앱 메뉴 · 왼쪽 바 · 세션 이름 ▾ · 화면 탭 · 창 단추.
 * 문서 탭은 여기 없다 — 칸마다 자기 머리(PaneHead)에 있다. 「창 나누기」 · 「옆에 노트」 · 「⌘ 명령」 단추도 없다(칸 ⋯ 메뉴와 명령 팔레트 Ctrl+K · Ctrl+Shift+P 로 옮겼다).
 */
export function TopBar({
  sidebarCollapsed,
  sidebarVisible = true,
  onToggleSidebar,
  sidebarMode,
  onSidebarModeChange,
  searchShortcut,
  onCloseWindow = closeWindow,
  appMenu,
  hideSidebarToggle = false,
  sessionName = t('기본'),
  sessionActions,
  clientLabel,
  screens,
  toolbarSlotRef,
  toolbarOwner = null,
  memoLink = null,
  stripSlotRef,
  statusChip = null,
}: TopBarProps) {
  // 앱 묶음(창 단추 앞): 번역기 단추는 어느 칸을 만지든 늘 있다(번역을 켜 둔 때만)
  const translatorService = useContext(TranslatorContext)
  const translatorWindow = useTranslatorWindow()
  const toolbarHostRef = useRef<HTMLDivElement | null>(null)
  useToolbarClusterOutline(toolbarHostRef, toolbarOwner !== null)
  // 도구줄 묶음(손잡이 · 주인 칩 · 도구)을 떼어 내는 일: 자리 하나를 모든 칸이 같이 쓴다. 떠 있는 동안 상단바에는 점선 자리 틀(dockRef)이 남는다
  const toolbarGripRef = useRef<HTMLButtonElement | null>(null)
  const toolbarDockRef = useRef<HTMLDivElement | null>(null)
  const toolbarFloat = useToolbarFloat(toolbarHostRef, toolbarGripRef, toolbarDockRef)
  // 붙어 있는 도구줄 자리가 좁으면 이어진 노트 칩을 감춘다(좁은 자리의 도구를 밀지 않는다). 떠 있는 카드는 폭이 내용만큼이라 늘 보인다
  const memoLinkRoomy = useWideEnough(toolbarHostRef, MEMO_LINK_MIN_HOST_PX, toolbarFloat.floating)
  const stripSlotValueRef = useRef(stripSlotRef)
  stripSlotValueRef.current = stripSlotRef
  const setStripSlot = useCallback((element: HTMLElement | null) => stripSlotValueRef.current?.(element), [])
  const [sessionMenu, setSessionMenu] = useState<{ left: number; top: number } | null>(null)
  const sessionRef = useRef<HTMLButtonElement | null>(null)
  // 접두키 + s: 세션 메뉴를 연다
  useEffect(() => {
    const open = () => {
      const box = sessionRef.current?.getBoundingClientRect()
      setSessionMenu({ left: box?.left ?? 0, top: (box?.bottom ?? 0) + 4 })
    }
    window.addEventListener('iwae:open-session-menu', open)
    return () => window.removeEventListener('iwae:open-session-menu', open)
  }, [])
  // 왼쪽 위 단추 묶음의 실제 폭. 사이드바가 이보다 좁으면 묶음이 첫 탭(왼쪽 모서리·곡선)을 덮었다 — 그만큼 탭을 민다
  const actionsRef = useRef<HTMLDivElement | null>(null)
  const [actionsWidth, setActionsWidth] = useState<number | null>(null)
  useEffect(() => {
    const element = actionsRef.current
    if (element === null) return
    const measure = () => setActionsWidth(Math.ceil(element.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // 오른쪽 창 단추 묶음(창 나누기·옆에 노트·창 단추)의 폭. 맨 오른쪽 탭 줄이 그만큼 비워 둔다
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [windowToolsWidth, setWindowToolsWidth] = useState<number | null>(null)
  useEffect(() => {
    const element = rootRef.current?.querySelector('.wincontrols')
    if (element == null) return
    const measure = () => setWindowToolsWidth(Math.ceil(element.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const widthVars: Record<string, string> = {}
  if (actionsWidth !== null && actionsWidth > 0) widthVars['--topbar-actions-w'] = `${actionsWidth}px`
  if (windowToolsWidth !== null && windowToolsWidth > 0) widthVars['--topbar-wincontrols-w'] = `${windowToolsWidth}px`
  return (
    <div
      ref={rootRef}
      className={`topbar${sidebarCollapsed ? ' topbar-sidebar-collapsed' : ''}${sidebarCollapsed || !sidebarVisible ? ' topbar-sidebar-unreserved' : ''}${isMacPlatform() ? ' topbar-mac' : ''}`}
      style={Object.keys(widthVars).length === 0 ? undefined : widthVars as CSSProperties}
      data-tauri-drag-region="deep"
    >
      <div className="topbar-leftcluster">
        <div className="topbar-leftcluster-actions" ref={actionsRef}>
        {appMenu === undefined ? null : <AppMenu groups={appMenu} />}
        {hideSidebarToggle ? null : (
          <button
            type="button"
            className="sidebar-toggle"
            aria-label={sidebarCollapsed ? t('사이드바 펼치기') : t('사이드바 접기')}
            aria-expanded={!sidebarCollapsed}
            onClick={onToggleSidebar}
          >
            <SidebarSimple size={15} weight={sidebarCollapsed ? 'regular' : 'fill'} aria-hidden="true" />
          </button>
        )}

        {sidebarCollapsed || !sidebarVisible ? null : (
          // 사이드바 보기는 사이드바 바로 위에 탭으로 단다. 고른 탭이 아래 사이드바와 이어진다
          <div className="topbar-nav topbar-side-tabs" data-tour="sidebar-tabs" role="radiogroup" aria-label={t('사이드바 보기')}>
            <button type="button" className={`topbar-navbtn${sidebarMode === 'library' ? ' topbar-navbtn-active' : ''}`} aria-label={t('탐색기')} title={t('탐색기')} role="radio" aria-checked={sidebarMode === 'library'} onClick={() => onSidebarModeChange('library')}>
              <TreeStructure size={15} weight="regular" aria-hidden="true" />
            </button>
            <button type="button" className={`topbar-navbtn${sidebarMode === 'outline' ? ' topbar-navbtn-active' : ''}`} aria-label={t('목록')} title={t('목록')} role="radio" aria-checked={sidebarMode === 'outline'} onClick={() => onSidebarModeChange('outline')}>
              <ListBullets size={15} weight="regular" aria-hidden="true" />
            </button>
            <button type="button" className={`topbar-navbtn${sidebarMode === 'thumbnails' ? ' topbar-navbtn-active' : ''}`} aria-label={t('미리보기')} title={t('미리보기')} role="radio" aria-checked={sidebarMode === 'thumbnails'} onClick={() => onSidebarModeChange('thumbnails')}>
              <ImagesSquare size={15} weight="regular" aria-hidden="true" />
            </button>
            <button type="button" className={`topbar-navbtn${sidebarMode === 'tools' ? ' topbar-navbtn-active' : ''}`} aria-label={t('PDF 도구')} title={t('PDF 도구')} role="radio" aria-checked={sidebarMode === 'tools'} onClick={() => onSidebarModeChange('tools')}>
              <Toolbox size={15} weight="regular" aria-hidden="true" />
            </button>
            <button type="button" className={`topbar-navbtn${sidebarMode === 'search' ? ' topbar-navbtn-active' : ''}`} aria-label={t('PDF 검색')} title={searchShortcut === undefined ? t('PDF 검색') : `${t('PDF 검색')} (${searchShortcut})`} data-tour="sidebar-search" role="radio" aria-checked={sidebarMode === 'search'} onClick={() => onSidebarModeChange('search')}>
              <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
            </button>
          </div>
        )}
        </div>
      </div>

      {/* "deep" 이어야 한다. 값 없는 속성은 이 div 자체를 눌렀을 때만 드래그로 치고,
          그 안의 빈 칸을 누르면 바깥 .topbar 의 deep 까지 올라가기 전에 막아 버린다. */}
      <div className="topbar-session-row" data-tauri-drag-region="deep">
        <button
          ref={sessionRef}
          type="button"
          className="topbar-session"
          aria-haspopup="menu"
          aria-expanded={sessionMenu !== null}
          title={t('세션')}
          data-tauri-drag-region="false"
          disabled={sessionActions === undefined}
          onClick={() => {
            if (sessionMenu !== null) { setSessionMenu(null); return }
            const box = sessionRef.current?.getBoundingClientRect()
            setSessionMenu({ left: box?.left ?? 0, top: (box?.bottom ?? 0) + 4 })
          }}
        >
          <span className="topbar-session-name">{sessionName}</span>
          <CaretDown size={11} weight="bold" aria-hidden="true" />
        </button>
        {clientLabel === undefined ? null : (
          <span className="topbar-client-label" title={t('같은 세션에 붙은 다른 앱 창입니다')}>{t('앱 창 {name}', { name: clientLabel })}</span>
        )}
        {sessionMenu !== null && sessionActions !== undefined ? (
          <SessionMenu
            current={sessionName}
            left={sessionMenu.left}
            top={sessionMenu.top}
            anchorRef={sessionRef}
            actions={sessionActions}
            onClose={(restore) => { setSessionMenu(null); if (restore) sessionRef.current?.focus() }}
          />
        ) : null}
        {screens === undefined ? null : (
          <ScreenTabs
            screens={screens.items}
            activeId={screens.activeId}
            lastId={screens.lastId}
            templates={screens.templates}
            onSelect={screens.onSelect}
            onRename={screens.onRename}
            onReorder={screens.onReorder}
            onClose={screens.onClose}
            onNew={screens.onNew}
          />
        )}
        {/* 지금 만지는 칸의 도구줄(MD · PDF 도구 · 노트 서식 줄). 남는 폭을 다 쓰고, 모자라면 도구줄이 스스로 「⋯」 로 접는다.
            맨 앞의 손잡이(묶음 맨 왼쪽, 주인 칩 앞)를 끌면 묶음 전체가 떠 있는 카드가 된다(이 요소 자신이 카드가 되고, 상단바에는 자리 틀이 남는다 — 칸들이 도구를 넣는 자리 요소는 그대로다).
            앞의 주인 칩(색 점 · 칸 번호 · 문서 종류)은 어느 칸의 도구인지 보이고, 도구 단추 규칙은 이 자리의 자기 규칙(.topbar-toolbar-host …)이다 */}
        <div
          ref={toolbarHostRef}
          className="topbar-toolbar-host"
          data-tour="toolbar"
          // 떠 있는 카드는 창 끌기 자리가 아니다("false": 바깥 줄의 deep 이 카드까지 내려오지 않게)
          data-tauri-drag-region={toolbarFloat.floating ? 'false' : 'deep'}
          data-owner={toolbarOwner === null ? undefined : toolbarOwner.kind}
          data-floating={toolbarFloat.floating ? '' : undefined}
          data-dragging={toolbarFloat.dragging ? '' : undefined}
        >
          {toolbarOwner === null ? null : (
            <button
              ref={toolbarGripRef}
              type="button"
              className="format-bar-grip topbar-toolbar-grip"
              aria-label={t('도구줄 옮기기')}
              title={t('도구줄 옮기기')}
              onPointerDown={toolbarFloat.onGripPointerDown}
              onKeyDown={toolbarFloat.onGripKeyDown}
              onClick={(event) => event.preventDefault()}
            >
              <DotsSixVertical size={16} weight="bold" aria-hidden="true" />
            </button>
          )}
          {toolbarOwner === null ? null : (
            <span className="topbar-owner-chip" role="img" aria-label={ownerLabel(toolbarOwner)} data-channel={toolbarOwner.channel ?? 'none'} title={t('이 도구는 현재 선택한 칸에 적용됩니다')}>
              <span className="topbar-owner-dot" aria-hidden="true" />
              {toolbarOwner.number === null ? null : <span className="topbar-owner-number">{toolbarOwner.number}</span>}
              {toolbarOwner.kind === 'markdown' ? <DocumentFormatIcon format={toolbarOwner.format ?? 'markdown'} size={16} /> : toolbarOwner.kind === 'memoNote' ? <NotePencil size={16} aria-hidden="true" /> : <FilePdf size={16} aria-hidden="true" />}
            </span>
          )}
          {toolbarOwner === null || memoLink === null || !memoLinkRoomy ? null : <MemoLinkChip link={memoLink} />}
          {/* 버전 칩 자리(주인 칩 바로 뒤): PDF 도구줄이 버전이 있는 문서일 때 포털로 그린다 */}
          {toolbarOwner === null ? null : <div className="topbar-version-slot" />}
          <div className="pane-toolbar topbar-toolbar-slot" ref={toolbarSlotRef} />
          {toolbarFloat.floating && toolbarOwner !== null ? (
            <button
              type="button"
              className="format-bar-btn topbar-toolbar-dock-btn"
              aria-label={t('도구줄 붙이기')}
              title={t('도구줄 붙이기')}
              onPointerDown={(event) => event.preventDefault()}
              onClick={toolbarFloat.dock}
            >
              <PushPin size={16} aria-hidden="true" />
            </button>
          ) : null}
          {toolbarFloat.floating && toolbarOwner !== null ? <div ref={setStripSlot} className="topbar-strip-slot" /> : null}
        </div>
        {toolbarFloat.floating ? (
          // 떠 있는 동안 상단바에 남는 자리 틀: 남는 폭을 그대로 차지해 뒤의 것들(상태 칩 · 번역기)이 밀리지 않고, 다시 붙일 곳을 점선으로 보인다
          <div ref={toolbarDockRef} className="topbar-toolbar-placeholder" data-tauri-drag-region="deep" data-owned={toolbarOwner === null ? undefined : ''} />
        ) : null}
        {toolbarFloat.snap === null ? null : (
          <div className="format-bar-snap" style={{ left: toolbarFloat.snap.left, top: toolbarFloat.snap.top, width: toolbarFloat.snap.width, height: toolbarFloat.snap.height }} />
        )}
        {statusChip}
        {translatorService === null ? null : (
          <div className="topbar-app-group" role="group" aria-label={t('앱')}>
            <button
              type="button"
              data-tour="translator"
              className={`topbar-app-btn${translatorWindow.open ? ' topbar-app-btn-active' : ''}`}
              aria-label={t('번역기')}
              title={t('번역기 띄우기')}
              aria-pressed={translatorWindow.open}
              onClick={(event) => { event.currentTarget.blur(); toggleTranslatorWindow() }}
            >
              <Translate size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <WindowControls onCloseWindow={onCloseWindow} />
    </div>
  )
}
