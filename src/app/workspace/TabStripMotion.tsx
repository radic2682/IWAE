import { Component, type RefObject } from 'react'
import { EASE_OUT, EASE_SPRING_FIRM, MOTION_BASE_MS, SPRING_FIRM_MS, canAnimate, fadeIn } from '../motion'
import { stripGapPx, tabFlipSuppressed } from './tabDrag'

/** 줄 왼쪽 끝에서 잰, 눈에 보이는 자리와 폭(px) */
export interface TabBox { readonly id: string; readonly left: number; readonly width: number }

export interface TabMove { readonly id: string; readonly shift: number; readonly from: number; readonly to: number }

/**
 * 이전 자리(before)에서 새 자리(after)로 가는 움직임. 폭도 함께 변할 수 있으므로, 옛 폭으로 늘어놓은 자리와 옛 자리의 차이만
 * 옮긴다(shift): 폭과 shift 가 같은 곡선으로 변하면 모든 탭이 옛 자리에서 새 자리까지 한 방향으로만 간다. 새로 생긴 탭은 넣지 않는다
 */
export function planTabMoves(before: readonly TabBox[], after: readonly TabBox[], gap: number): TabMove[] {
  const old = new Map(before.map((box) => [box.id, box]))
  const moves: TabMove[] = []
  let left = after[0]?.left ?? 0
  for (const box of after) {
    const was = old.get(box.id)
    const from = was?.width ?? box.width
    if (was !== undefined) moves.push({ id: box.id, shift: was.left - left, from, to: box.width })
    left += from + gap
  }
  return moves
}

const tabsOf = (strip: HTMLElement): HTMLElement[] => Array.from(strip.querySelectorAll<HTMLElement>('.pane-top-tab'))

function boxesOf(strip: HTMLElement): TabBox[] {
  const origin = strip.getBoundingClientRect().left
  return tabsOf(strip).map((element) => {
    const box = element.getBoundingClientRect()
    return { id: element.dataset.tabId ?? '', left: box.left - origin, width: box.width }
  })
}

const running = new WeakMap<HTMLElement, Animation>()

/** 탭이 움직이는 중이면 다 멈출 때 끝나는 약속, 아니면 null. 움직이는 탭의 자리와 폭을 재면 넘침을 잘못 안다 */
export function tabsSettled(strip: HTMLElement): Promise<unknown> | null {
  const moving = tabsOf(strip).map((element) => running.get(element)).filter((animation) => animation?.playState === 'running')
  return moving.length === 0 ? null : Promise.allSettled(moving.map((animation) => animation!.finished))
}

function animateTabs(strip: HTMLElement, before: readonly TabBox[]): void {
  const elements = new Map(tabsOf(strip).map((element) => [element.dataset.tabId ?? '', element]))
  for (const element of elements.values()) running.get(element)?.cancel()
  if (!canAnimate() || tabFlipSuppressed()) return
  const after = boxesOf(strip)
  const known = new Set(before.map((box) => box.id))
  const moves = planTabMoves(before, after, stripGapPx(strip))
  // 순서만 바뀌면(끌기) 스프링으로, 닫히거나 폭이 바뀌면 넘침 없는 곡선으로: 닫을 때 넘쳤다 돌아오면 좌우로 튕겨 보인다
  const settles = before.length > moves.length || moves.some((move) => Math.abs(move.from - move.to) >= 0.5)
  const timing = settles ? { duration: MOTION_BASE_MS, easing: EASE_OUT } : { duration: SPRING_FIRM_MS, easing: EASE_SPRING_FIRM }
  for (const { id, shift, from, to } of moves) {
    const element = elements.get(id)
    const resized = Math.abs(from - to) >= 0.5
    if (element === undefined || (Math.abs(shift) < 0.5 && !resized)) continue
    const frame = (x: number, width: number): Keyframe => ({
      transform: `translateX(${x}px)`,
      ...(resized ? { width: `${width}px`, minWidth: `${width}px`, maxWidth: `${width}px`, flexBasis: `${width}px` } : {}),
    })
    running.set(element, element.animate([frame(shift, from), frame(0, to)], timing))
  }
  for (const [id, element] of elements) if (!known.has(id)) fadeIn(element)
}

interface TabStripMotionProps {
  readonly stripRef: RefObject<HTMLElement | null>
  /** 탭 차례나 폭 고정이 바뀌면 달라지는 값: 이때 미끄러진다 */
  readonly motionKey: string
  readonly activeId: string | null
  readonly count: number
}

/**
 * 탭 줄의 움직임: 이웃 탭이 새 자리로 미끄러지고, 새로 생긴 탭은 부드럽게 나타나며, 보는 탭이 줄 안에 보이게 한다.
 * 옛 자리는 바뀌기 바로 전에 잰다(그래서 클래스 컴포넌트다): 전에 재어 둔 자리는 칸 폭이나 탭 폭이 그 사이 바뀌면 틀려서,
 * 탭을 닫을 때 엉뚱한 곳에서 미끄러져 들어왔다. 줄을 먼저 스크롤하고 재므로 움직이는 동안 스크롤이 끼어들지 않는다
 */
export class TabStripMotion extends Component<TabStripMotionProps> {
  override componentDidMount(): void {
    this.showActive()
  }

  override getSnapshotBeforeUpdate(previous: TabStripMotionProps): readonly TabBox[] | null {
    const strip = this.props.stripRef.current
    return strip === null || previous.motionKey === this.props.motionKey ? null : boxesOf(strip)
  }

  override componentDidUpdate(previous: TabStripMotionProps, _state: unknown, before: readonly TabBox[] | null): void {
    const strip = this.props.stripRef.current
    if (strip === null) return
    if (before !== null) for (const element of tabsOf(strip)) running.get(element)?.cancel()
    if (previous.activeId !== this.props.activeId || previous.count !== this.props.count) this.showActive()
    // 탭 줄이 넘침 단추(⌄ n)를 켜고 끄며 한 번 더 그린 뒤(그리기 전), 마지막 자리를 재서 움직인다
    if (before !== null) queueMicrotask(() => { animateTabs(strip, before) })
  }

  private showActive(): void {
    const strip = this.props.stripRef.current
    const active = strip === null ? undefined : tabsOf(strip).find((element) => element.dataset.tabId === this.props.activeId)
    active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }

  override render(): null {
    return null
  }
}
