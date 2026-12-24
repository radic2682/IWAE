import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { DotsSixVertical, Plus } from '@phosphor-icons/react'
import { t } from '../../../i18n'
import { moveTopBlock, topBlocks } from './blockMove'
import { PLUS_SLASH_META } from './slash'

/**
 * 블록 손잡이: 맨 위 블록에 마우스를 올리면 왼쪽 여백에 ⋮⋮(끌어서 옮기기)와 ＋(아래에 새 블록 + 슬래시 메뉴)가 뜬다.
 * 끌기는 포인터 이벤트로 직접 한다(블록 사이의 줄이 놓일 자리를 보인다). 문서에서 블록의 순서만 바꾸고 내용은 건드리지 않는다.
 */

export interface BlockHandleProps {
  readonly editor: Editor
  readonly hostRef: RefObject<HTMLElement | null>
}

interface Hover {
  readonly index: number
  readonly top: number
  readonly left: number
  // 왼쪽 여백이 좁아 옮기기 손잡이만 보인다
  readonly compact: boolean
}

interface BlockBox {
  readonly index: number
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/** 화면의 맨 위 블록 네모들(문서 순서) */
function blockBoxes(editor: Editor): BlockBox[] {
  const boxes: BlockBox[] = []
  for (const block of topBlocks(editor.state)) {
    const dom = editor.view.nodeDOM(block.from)
    if (!(dom instanceof HTMLElement)) continue
    const rect = dom.getBoundingClientRect()
    boxes.push({ index: block.index, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right })
  }
  return boxes
}

/** 포인터 높이에 놓일 틈 번호(0 = 맨 앞 … n = 맨 뒤): 가운데선이 포인터보다 위에 있는 블록 수 */
export function dropSlotAt(boxes: readonly { readonly top: number; readonly bottom: number }[], y: number): number {
  let slot = 0
  for (const box of boxes) if ((box.top + box.bottom) / 2 < y) slot += 1
  return slot
}

/** 틈의 화면 높이: 앞 블록 아래와 뒤 블록 위의 가운데 */
function slotY(boxes: readonly BlockBox[], slot: number): number {
  const before = boxes[slot - 1]
  const after = boxes[slot]
  if (before === undefined) return after?.top ?? 0
  if (after === undefined) return before.bottom
  return (before.bottom + after.top) / 2
}

function scrollParent(element: HTMLElement): HTMLElement {
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return element
}

export function BlockHandle({ editor, hostRef }: BlockHandleProps) {
  const [hover, setHover] = useState<Hover | null>(null)
  const [drag, setDrag] = useState<{ readonly slot: number; readonly y: number; readonly left: number; readonly right: number } | null>(null)
  const overHandle = useRef(false)
  const dragging = useRef<{ index: number; startY: number; moved: boolean; pointerId: number } | null>(null)
  const frame = useRef(0)
  const lastPointer = useRef({ x: 0, y: 0 })

  const locate = useCallback((x: number, y: number) => {
    const host = hostRef.current
    if (host === null) return
    const hostRect = host.getBoundingClientRect()
    if (x < hostRect.left || x > hostRect.right || y < hostRect.top || y > hostRect.bottom) { setHover(null); return }
    const boxes = blockBoxes(editor)
    // 블록 사이의 빈틈에서도 가장 가까운 블록을 잡는다
    let found: BlockBox | undefined
    let best = Infinity
    for (const box of boxes) {
      const distance = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0
      if (distance < best) { best = distance; found = box }
    }
    if (found === undefined || best > 18) { setHover(null); return }
    const dom = editor.view.nodeDOM(topBlocks(editor.state)[found.index]?.from ?? 0)
    const lineHeight = dom instanceof HTMLElement ? Number.parseFloat(getComputedStyle(dom).lineHeight) : Number.NaN
    const line = Number.isFinite(lineHeight) ? lineHeight : 28
    const top = found.top + Math.max((line - 24) / 2, 0)
    const compact = found.left - hostRect.left < 56
    const left = compact ? Math.max(found.left - 26, hostRect.left) : found.left - 52
    setHover((current) => (current !== null && current.index === found.index && current.top === top && current.left === left && current.compact === compact ? current : { index: found.index, top, left, compact }))
  }, [editor, hostRef])

  useEffect(() => {
    const host = hostRef.current
    if (host === null) return undefined
    const move = (event: PointerEvent) => {
      lastPointer.current = { x: event.clientX, y: event.clientY }
      if (dragging.current !== null) return
      if (event.pointerType === 'touch') return
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => locate(event.clientX, event.clientY))
    }
    const leave = () => { if (!overHandle.current && dragging.current === null) setHover(null) }
    const hide = () => { if (dragging.current === null) setHover(null) }
    host.addEventListener('pointermove', move)
    host.addEventListener('pointerleave', leave)
    host.addEventListener('scroll', hide, true)
    // 글을 치기 시작하면 손잡이는 비킨다
    editor.on('update', hide)
    return () => {
      cancelAnimationFrame(frame.current)
      host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerleave', leave)
      host.removeEventListener('scroll', hide, true)
      editor.off('update', hide)
    }
  }, [editor, hostRef, locate])

  const addBelow = () => {
    if (hover === null) return
    const block = topBlocks(editor.state)[hover.index]
    if (block === undefined) return
    const empty = block.node.type.name === 'paragraph' && block.node.content.size === 0
    const slash = { type: 'paragraph', content: [{ type: 'text', text: '/' }] }
    const typed = { from: (empty ? block.from : block.to) + 1, added: !empty }
    if (empty) editor.chain().focus().setMeta(PLUS_SLASH_META, typed).insertContentAt({ from: block.from + 1, to: block.from + 1 }, '/').run()
    else editor.chain().focus().setMeta(PLUS_SLASH_META, typed).insertContentAt(block.to, slash).setTextSelection(block.to + 2).run()
    setHover(null)
  }

  const onGripDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || hover === null) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = { index: hover.index, startY: event.clientY, moved: false, pointerId: event.pointerId }
  }

  const onGripMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragging.current
    if (state === null) return
    if (!state.moved && Math.abs(event.clientY - state.startY) < 4) return
    state.moved = true
    const boxes = blockBoxes(editor)
    const slot = dropSlotAt(boxes, event.clientY)
    const content = boxes.length === 0 ? null : { left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)) }
    setDrag({ slot, y: slotY(boxes, slot), left: content?.left ?? 0, right: content?.right ?? 0 })
    // 위 · 아래 끝에 닿으면 문서를 미리 굴린다
    const host = hostRef.current
    if (host !== null) {
      const rect = host.getBoundingClientRect()
      const scroller = scrollParent(editor.view.dom as HTMLElement)
      if (event.clientY < rect.top + 36) scroller.scrollTop -= 14
      else if (event.clientY > rect.bottom - 36) scroller.scrollTop += 14
    }
  }

  const finish = (event: React.PointerEvent<HTMLButtonElement>, cancel: boolean) => {
    const state = dragging.current
    dragging.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    const target = drag
    setDrag(null)
    if (state === null) return
    if (!state.moved) {
      // 그냥 누르면 그 블록 끝에 커서를 놓는다
      const block = topBlocks(editor.state)[state.index]
      if (block !== undefined && !cancel) editor.chain().focus().setTextSelection(Math.max(block.to - 1, block.from + 1)).run()
      return
    }
    if (cancel || target === null) return
    const tr = moveTopBlock(editor.state, state.index, target.slot)
    if (tr !== null) { editor.view.dispatch(tr); editor.view.focus() }
    setHover(null)
  }

  // 끄는 중 Esc 는 옮기기를 취소한다
  const isDragging = drag !== null
  useEffect(() => {
    if (!isDragging) return undefined
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { dragging.current = null; setDrag(null) } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [isDragging])

  if (hover === null && drag === null) return null
  return createPortal(
    <>
      {hover !== null ? (
        <div
          className="md-block-handle"
          style={{ left: hover.left, top: hover.top }}
          data-dragging={drag !== null ? 'true' : undefined}
          onPointerEnter={() => { overHandle.current = true }}
          onPointerLeave={() => { overHandle.current = false; if (dragging.current === null) setHover(null) }}
          onMouseDown={(event) => event.preventDefault()}
        >
          {!hover.compact ? <button type="button" className="md-block-handle-btn" title={t('눌러서 새 블록 넣기')} aria-label={t('아래에 블록 넣기')} onClick={addBelow}>
            <Plus size={15} weight="bold" aria-hidden="true" />
          </button> : null}
          <button
            type="button"
            className="md-block-handle-btn md-block-handle-grip"
            title={t('끌어서 옮기기')}
            aria-label={t('블록 옮기기')}
            onPointerDown={onGripDown}
            onPointerMove={onGripMove}
            onPointerUp={(event) => finish(event, false)}
            onPointerCancel={(event) => finish(event, true)}
          >
            <DotsSixVertical size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {drag !== null ? <div className="md-drop-line" style={{ top: drag.y - 1, left: drag.left, width: Math.max(drag.right - drag.left, 0) }} /> : null}
    </>,
    document.body,
  )
}
