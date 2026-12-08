import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowsInSimple, CaretLeft, CaretRight, MagnifyingGlassMinus, MagnifyingGlassPlus, X } from '@phosphor-icons/react'
import '../../ui/markdown-image-viewer.css'
import { t } from '../../i18n'
import { useFocusTrap } from '../../ui/useFocusTrap'
import { centerTransform, fitScale, percentOf, wheelFactor, zoomAround, type ViewTransform } from '../../core/imageViewerMath'

export interface ViewerImage {
  readonly src: string
  readonly alt: string
  /** 원래 크기(px). 아직 모르면 0 — 그림이 불러와진 뒤에 채운다 */
  readonly width: number
  readonly height: number
}

const STEP = 1.25
const DRAG_SLOP = 4

/** 아래 막대(와 그 위 그림 설명)가 차지하는 높이 — 창에 맞출 때 그림이 막대에 가리지 않게 뺀다 */
const BAR_ROOM = 72

function viewSize(): { readonly w: number; readonly h: number } {
  return { w: window.innerWidth, h: Math.max(window.innerHeight - BAR_ROOM, 120) }
}

/** 크게 볼 수 있는 그림: 이미 불러온(src 가 있는) 그림. 못 읽은 그림 자리표시는 <img> 가 아니다 */
export function isViewableImage(image: HTMLImageElement): boolean {
  return (image.getAttribute('src') ?? '') !== '' && image.closest('.md-image-blocked') === null
}

/** 같은 글(article) 안의 불러온 그림을 글 순서대로 모으고, 누른 그림의 자리를 돌려준다 */
export function collectViewerImages(article: Element, clicked: HTMLImageElement): { readonly items: readonly ViewerImage[]; readonly index: number } | null {
  const all = [...article.querySelectorAll<HTMLImageElement>('img')].filter(isViewableImage)
  const index = all.indexOf(clicked)
  if (index < 0) return null
  return { items: all.map((image) => ({ src: image.src, alt: image.alt, width: image.naturalWidth, height: image.naturalHeight })), index }
}

interface ViewerState { readonly items: readonly ViewerImage[]; readonly index: number }

/**
 * 그림 크게 보기를 한 화면에 붙이는 훅. element 를 화면 안 아무 곳에나 그리고,
 * onPointerDown·openFromClick 으로 눌렀을 때 끌었는지(끌었으면 열지 않는다)를 가려 연다.
 */
export function useMarkdownImageViewer(): {
  readonly element: ReactNode
  readonly openImage: (article: Element, image: HTMLImageElement) => boolean
  readonly onPointerDown: (event: ReactPointerEvent) => void
  /** 누른 것이 그림이면 열고 true. 링크 안 그림·끌기·글 선택은 열지 않는다 */
  readonly openFromClick: (event: ReactMouseEvent, article: Element | null) => boolean
} {
  const [state, setState] = useState<ViewerState | null>(null)
  const down = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const openImage = useCallback((article: Element, image: HTMLImageElement): boolean => {
    const found = collectViewerImages(article, image)
    if (found === null) return false
    setState(found)
    return true
  }, [])
  const onPointerDown = useCallback((event: ReactPointerEvent) => { down.current = { x: event.clientX, y: event.clientY } }, [])
  const openFromClick = useCallback((event: ReactMouseEvent, article: Element | null): boolean => {
    const start = down.current
    down.current = null
    if (article === null || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
    const target = event.target
    if (!(target instanceof HTMLImageElement) || !article.contains(target) || target.closest('a[href]') !== null) return false
    if (start !== null && Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_SLOP) return false
    if ((window.getSelection()?.toString() ?? '') !== '') return false
    return openImage(article, target)
  }, [openImage])
  const close = useCallback(() => setState(null), [])
  const element = state === null ? null : <MarkdownImageViewer items={state.items} index={state.index} onClose={close} />
  return { element, openImage, onPointerDown, openFromClick }
}

interface MarkdownImageViewerProps {
  readonly items: readonly ViewerImage[]
  readonly index: number
  readonly onClose: () => void
}

export function MarkdownImageViewer({ items, index: startIndex, onClose }: MarkdownImageViewerProps) {
  const [index, setIndex] = useState(startIndex)
  const [natural, setNatural] = useState<Readonly<Record<number, { readonly w: number; readonly h: number }>>>({})
  const [view, setView] = useState<ViewTransform>({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const item = items[index] ?? items[0]!
  const known = natural[index] ?? (item.width > 0 && item.height > 0 ? { w: item.width, h: item.height } : null)
  const knownRef = useRef(known)
  knownRef.current = known
  const dragMoved = useRef(false)
  const total = items.length
  useFocusTrap(rootRef)

  const apply = useCallback((next: ViewTransform) => { viewRef.current = next; setView(next) }, [])
  const fit = useCallback(() => {
    const size = knownRef.current
    const { w, h } = viewSize()
    if (size === null) return
    apply(centerTransform(fitScale(size.w, size.h, w, h), size.w, size.h, w, h))
  }, [apply])
  const actual = useCallback((px?: number, py?: number) => {
    const { w, h } = viewSize()
    const size = knownRef.current
    if (size === null) { apply({ ...viewRef.current, scale: 1 }); return }
    if (px === undefined || py === undefined) { apply(centerTransform(1, size.w, size.h, w, h)); return }
    apply(zoomAround(viewRef.current, 1, px, py))
  }, [apply])
  const zoomBy = useCallback((factor: number, px?: number, py?: number) => {
    const { w, h } = viewSize()
    apply(zoomAround(viewRef.current, viewRef.current.scale * factor, px ?? w / 2, py ?? h / 2))
  }, [apply])
  const go = useCallback((step: number) => {
    setIndex((current) => Math.min(Math.max(current + step, 0), total - 1))
  }, [total])

  // 그림이 바뀌거나 처음 크기를 알게 되면 창에 맞춘다
  const sizeKey = known === null ? '' : `${known.w}x${known.h}`
  useLayoutEffect(() => { fit() }, [index, sizeKey, fit])

  // 창 크기가 바뀌어도 맞춤 상태면 맞춤을 유지한다
  useEffect(() => {
    const onResize = () => {
      const size = knownRef.current
      if (size === null) return
      const { w, h } = viewSize()
      const current = viewRef.current
      const wasFit = Math.abs(current.scale - fitScale(size.w, size.h, w, h)) < 0.001
      if (wasFit) fit()
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [fit])

  // 휠: React 의 onWheel 은 passive 라 막을 수 없어서 직접 단다. 문서가 같이 구르지 않게 한다
  useEffect(() => {
    const root = rootRef.current
    if (root === null) return undefined
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      zoomBy(wheelFactor(event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY), event.clientX, event.clientY)
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [zoomBy])

  // 키: 뒤의 문서·창이 같은 키를 받지 않게 가장 먼저 받아 멈춘다
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      let handled = true
      switch (event.key) {
        case 'Escape': onClose(); break
        case '+': case '=': zoomBy(STEP); break
        case '-': case '_': zoomBy(1 / STEP); break
        case '0': fit(); break
        case '1': actual(); break
        case 'ArrowLeft': if (total > 1) go(-1); break
        case 'ArrowRight': if (total > 1) go(1); break
        // Tab 은 창 안 단추 사이를 돈다. 그 밖의 키는 뒤의 문서·칸 단축키로 새지 않게 모두 여기서 멈춘다
        case 'Tab': return
        // Enter·Space 는 고른 단추를 누른다(기본 동작은 두고 뒤로만 새지 않게)
        case 'Enter': case ' ': handled = false; break
        default: break
      }
      if (handled) event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [actual, fit, go, onClose, total, zoomBy])

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest('.md-image-viewer-bar') !== null)) return
    const startX = event.clientX
    const startY = event.clientY
    const origin = viewRef.current
    dragMoved.current = false
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (!dragMoved.current && Math.hypot(dx, dy) <= DRAG_SLOP) return
      if (!dragMoved.current) setDragging(true)
      dragMoved.current = true
      apply({ ...origin, x: origin.x + dx, y: origin.y + dy })
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation()
  const label = (text: string) => ({ 'aria-label': text, title: text })

  return createPortal(
    <div
      ref={rootRef}
      className="md-image-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={t('그림 크게 보기')}
      data-native-wheel=""
      data-dragging={dragging ? 'true' : 'false'}
      tabIndex={-1}
      onPointerDown={(event) => { stop(event); startDrag(event) }}
      onMouseDown={stop}
      onMouseUp={stop}
      onContextMenu={stop}
      onKeyDown={stop}
      onKeyUp={stop}
      onDoubleClick={(event) => {
        stop(event)
        if (!(event.target instanceof HTMLImageElement)) return
        const size = knownRef.current
        if (size !== null && Math.abs(viewRef.current.scale - 1) < 0.005) fit()
        else actual(event.clientX, event.clientY)
      }}
      onClick={(event) => {
        stop(event)
        if (dragMoved.current) { dragMoved.current = false; return }
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <img
        key={index}
        className="md-image-viewer-img"
        src={item.src}
        alt={item.alt}
        draggable={false}
        style={{
          width: known?.w,
          height: known?.h,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          visibility: known === null ? 'hidden' : 'visible',
        }}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget
          if (naturalWidth > 0 && naturalHeight > 0) setNatural((current) => ({ ...current, [index]: { w: naturalWidth, h: naturalHeight } }))
        }}
      />
      {item.alt.trim() !== '' ? <div className="md-image-viewer-alt">{item.alt}</div> : null}
      <div className="md-image-viewer-bar">
        {total > 1 ? (
          <>
            <button type="button" {...label(t('이전 그림'))} disabled={index === 0} onClick={() => go(-1)}><CaretLeft size={15} aria-hidden="true" /></button>
            <span className="md-image-viewer-count" aria-live="polite">{index + 1} / {total}</span>
            <button type="button" {...label(t('다음 그림'))} disabled={index === total - 1} onClick={() => go(1)}><CaretRight size={15} aria-hidden="true" /></button>
            <span className="md-image-viewer-sep" aria-hidden="true" />
          </>
        ) : null}
        <button type="button" {...label(t('축소'))} onClick={() => zoomBy(1 / STEP)}><MagnifyingGlassMinus size={15} aria-hidden="true" /></button>
        <span className="md-image-viewer-percent" data-testid="md-image-viewer-percent">{percentOf(view.scale)}%</span>
        <button type="button" {...label(t('확대'))} onClick={() => zoomBy(STEP)}><MagnifyingGlassPlus size={15} aria-hidden="true" /></button>
        <button type="button" {...label(t('창에 맞춤'))} onClick={fit}><ArrowsInSimple size={15} aria-hidden="true" /></button>
        <button type="button" {...label(t('원래 크기'))} onClick={() => actual()}><span aria-hidden="true">1:1</span></button>
        <span className="md-image-viewer-sep" aria-hidden="true" />
        <button type="button" {...label(t('닫기'))} onClick={onClose}><X size={15} aria-hidden="true" /></button>
      </div>
    </div>,
    document.body,
  )
}
