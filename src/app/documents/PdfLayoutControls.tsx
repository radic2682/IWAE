import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PDF_SPLIT_LAYOUTS, pdfSplitLayout, type PdfSplitLayout, type PdfSplitLayoutId } from '../../core/pdfSplit'
import type { PdfSpread } from '../../core/pdfViewPrefs'
import { t } from '../../i18n'
import { useMenuKeyboard } from '../../ui/useMenuKeyboard'
import type { ContextMenuEntry } from '../../ui/ContextMenu'
import { useStableCallback } from '../../ui/useStableCallback'
import { ContinuousIcon, HideMarksIcon, OnePageIcon, ShowIcon, ShowOpenNotesIcon, SplitScreenIcon, ThreePagesToolIcon, TwoPagesIcon } from '../../ui/icons/toolIcons'

export interface PdfPageLayout {
  readonly spread: PdfSpread
  readonly continuous: boolean
}

/** 세 장 보기: 쪽 세 장을 나란히 */
export function ThreePagesIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth="16" strokeLinejoin="round" aria-hidden="true">
      <rect x="20" y="52" width="60" height="152" rx="8" />
      <rect x="98" y="52" width="60" height="152" rx="8" />
      <rect x="176" y="52" width="60" height="152" rx="8" />
    </svg>
  )
}

/**
 * 고르기 목록의 배치 미리보기(가로로 긴 창 모양): 칸마다 옅게 칠한 둥근 네모, 칸 머리에 짧은 줄(탭·제목 자리)을 그려
 * 「창이 이렇게 나뉜다」가 한눈에 보이게 한다. 색은 currentColor(고른 배치는 강조색)
 */
export function SplitLayoutPreview({ layout }: { readonly layout: PdfSplitLayout }) {
  const width = 44
  const height = 30
  const pad = 2
  const gap = 2.2
  const colWidth = (width - pad * 2 - gap * (layout.cols - 1)) / layout.cols
  const rowHeight = (height - pad * 2 - gap * (layout.rows - 1)) / layout.rows
  return (
    <svg className="split-preview" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <rect x="0.6" y="0.6" width={width - 1.2} height={height - 1.2} rx="4" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
      {layout.cells.map((cell, index) => {
        const x = pad + cell.col * (colWidth + gap)
        const y = pad + cell.row * (rowHeight + gap)
        const w = colWidth * cell.colSpan + gap * (cell.colSpan - 1)
        const h = rowHeight * cell.rowSpan + gap * (cell.rowSpan - 1)
        return (
          <g key={index}>
            <rect x={x} y={y} width={w} height={h} rx="2.4" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeOpacity="0.75" strokeWidth="1" />
            <line x1={x + 3} y1={y + 3.6} x2={x + Math.min(w - 3, 3 + w * 0.45)} y2={y + 3.6} stroke="currentColor" strokeOpacity="0.7" strokeWidth="1.4" strokeLinecap="round" />
          </g>
        )
      })}
    </svg>
  )
}

/** 화면 나누기 배치 그림(도구줄 단추용 작은 그림): 칸마다 네모 하나 */
export function SplitLayoutIcon({ layout, size = 16 }: { readonly layout: PdfSplitLayout; readonly size?: number }) {
  const pad = 1.5
  const gap = 1.6
  const inner = 16 - pad * 2
  const colWidth = (inner - gap * (layout.cols - 1)) / layout.cols
  const rowHeight = (inner - gap * (layout.rows - 1)) / layout.rows
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      {layout.cells.map((cell, index) => (
        <rect
          key={index}
          x={pad + cell.col * (colWidth + gap)}
          y={pad + cell.row * (rowHeight + gap)}
          width={colWidth * cell.colSpan + gap * (cell.colSpan - 1)}
          height={rowHeight * cell.rowSpan + gap * (cell.rowSpan - 1)}
          rx="1.2"
        />
      ))}
    </svg>
  )
}

/** 쪽 배치 메뉴 항목: 한 장 · 두 장 · 세 장은 하나만 고르고, 연속 보기는 따로 켜고 끈다 */
export function pageLayoutEntries(layout: PdfPageLayout, onChange: (layout: PdfPageLayout) => void): ContextMenuEntry[] {
  const spread = (value: PdfSpread, label: string, icon: ReactNode): ContextMenuEntry => ({ key: value, icon, label, check: layout.spread === value, onSelect: () => onChange({ ...layout, spread: value }) })
  return [
    { key: 'layout-title', note: t('쪽 배치') },
    spread('single', t('한 장 보기'), <OnePageIcon size={16} />),
    spread('double', t('두 장 보기'), <TwoPagesIcon size={16} />),
    spread('triple', t('세 장 보기'), <ThreePagesToolIcon size={16} />),
    { key: 'layout-sep', separator: true },
    { key: 'continuous', icon: <ContinuousIcon size={16} />, label: t('연속 보기'), check: layout.continuous, toggle: true, onSelect: () => onChange({ ...layout, continuous: !layout.continuous }) },
  ]
}

/** 「보기 ▾」 단추에 그릴 쪽 배치 그림 */
export function pageLayoutIcon(spread: PdfSpread): ReactNode {
  return spread === 'double' ? <TwoPagesIcon size={16} /> : spread === 'triple' ? <ThreePagesToolIcon size={16} /> : <OnePageIcon size={16} />
}

/** 화면 나누기 목록을 단추 아래(오른쪽 끝을 맞춰) 놓을 자리 */
export function splitMenuPlace(button: HTMLElement): { readonly top: number; readonly right: number } {
  const rect = button.getBoundingClientRect()
  return { top: rect.bottom + 6, right: Math.max(window.innerWidth - rect.right, 8) }
}

/** 화면 나누기 배치 그림 목록. PDF 화면이 도구줄보다 위 층이라 창 맨 위 층에 띄운다 */
export function PdfSplitMenu({ place, value, onChange, onClose, anchor }: {
  readonly place: { readonly top: number; readonly right: number }
  readonly value: PdfSplitLayoutId
  readonly onChange: (id: PdfSplitLayoutId) => void
  readonly onClose: () => void
  /** 목록을 연 단추: 닫히면 초점이 돌아가고, 그것을 누르는 것은 바깥 누름으로 치지 않는다 */
  readonly anchor: RefObject<HTMLElement | null>
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const close = useStableCallback(onClose)
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && (anchor.current?.contains(event.target) || menuRef.current?.contains(event.target))) return
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [anchor, close])
  // 열리면 항목에 초점, ↑↓←→ · Home · End 로 옮기고, Esc 는 닫고 단추로 돌아간다
  useMenuKeyboard({ open: true, menuRef, returnTo: anchor, onClose, grid: true })
  return createPortal(
    <div ref={menuRef} className="pdf-split-menu" role="menu" aria-label={t('화면 나누기')} style={{ top: place.top, right: place.right }}>
      <div className="pdf-split-menu-head">{t('화면 나누기: 같은 PDF의 다른 쪽을 함께 봅니다')}</div>
      <div className="pdf-split-menu-grid">
        {PDF_SPLIT_LAYOUTS.map((layout) => (
          <button
            key={layout.id}
            type="button"
            role="menuitemradio"
            aria-checked={layout.id === value}
            className={`pdf-split-menu-item${layout.id === value ? ' pdf-split-menu-item-active' : ''}`}
            title={layout.label}
            onClick={() => {
              onChange(layout.id)
              onClose()
              anchor.current?.focus({ preventScroll: true })
            }}
          >
            <SplitLayoutPreview layout={layout} />
            <span>{layout.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}

/** 화면 나누기 단추(쪽 배치가 없는 Markdown). 누르면 배치 그림 목록이 펼쳐진다 */
export function PdfSplitPicker({ value, onChange, buttonClassName }: {
  readonly value: PdfSplitLayoutId
  readonly onChange: (id: PdfSplitLayoutId) => void
  readonly buttonClassName: string
}) {
  const [place, setPlace] = useState<{ readonly top: number; readonly right: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  return (
    <div className="pdf-split-picker">
      <button
        ref={buttonRef}
        type="button"
        className={`${buttonClassName}${value !== 'single' ? ' toolbar-tool-btn-active tb-toggle-on' : ''}`}
        aria-label={t('화면 나누기')}
        title={t('{label} (지금: {current})', { label: t('화면 나누기'), current: pdfSplitLayout(value).label })}
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onClick={(event) => {
          const next = splitMenuPlace(event.currentTarget)
          setPlace((shown) => (shown !== null ? null : next))
        }}
      >
        <SplitScreenIcon size={15} />
      </button>
      {place === null ? null : <PdfSplitMenu place={place} value={value} onChange={onChange} onClose={() => setPlace(null)} anchor={buttonRef} />}
    </div>
  )
}

/** 표시 보기 방식: 내가 단 표시(형광펜·메모·책갈피)를 모두 보일지, 열린 노트 것만 보일지, 모두 숨길지 */
export type DisplayMode = 'all' | 'notes' | 'hide'

/**
 * 「표시 ▾」 메뉴 항목: 모두 보기 · 열린 노트 것만(열린 노트 필터가 있는 PDF 만) · 숨기기 중 하나.
 * 깨끗이 보기(숨기기)와 열린 노트 표시만 보기를 하나로 합친 것이다. PDF·Markdown 이 같이 쓴다
 */
export function displayEntries(mode: DisplayMode, withNotes: boolean, onChange: (mode: DisplayMode) => void): ContextMenuEntry[] {
  const entry = (value: DisplayMode, label: string, icon: ReactNode): ContextMenuEntry => ({ key: value, icon, label, check: value === mode, onSelect: () => onChange(value) })
  return [
    entry('all', t('모두 보기'), <ShowIcon size={16} />),
    ...(withNotes ? [entry('notes', t('열린 노트 것만'), <ShowOpenNotesIcon size={16} />)] : []),
    entry('hide', t('숨기기'), <HideMarksIcon size={16} />),
  ]
}
