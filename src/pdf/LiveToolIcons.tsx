import type { ReactNode } from 'react'
import { ArrowToolIcon, EllipseToolIcon, HighlighterIcon, LineToolIcon, PenIcon, RectToolIcon } from '../ui/icons/toolIcons'
import { useHighlightTool } from './highlightToolStore'
import { useToolStyle, type DrawTool } from './overlayToolStore'

/**
 * 지금 색이 아이콘에 비치는 색 도구 아이콘. 아이콘 자체(toolIcons)는 그림만 그리고,
 * 여기서 도구줄 단추 · 서식 띠 칩 · 그리기 고르기 메뉴가 같은 색을 받아 쓴다.
 */

/** 형광펜: 지금 형광펜 색(색 목록의 id 를 data-hl 로 달아 색 규칙이 칠한다) */
export function LiveHighlighterIcon({ size }: { readonly size?: number }) {
  const [tool] = useHighlightTool()
  return <HighlighterIcon size={size} hl={tool.color} />
}

const COLORED: Readonly<Partial<Record<DrawTool, (props: { size?: number; tint?: string }) => ReactNode>>> = {
  pen: PenIcon,
  line: LineToolIcon,
  arrow: ArrowToolIcon,
  rect: RectToolIcon,
  ellipse: EllipseToolIcon,
}

/** 펜 · 선 · 화살표 · 네모 · 동그라미: 그 도구가 지금 쓰는 색. color 를 주면(고른 덮개의 색) 그것을 쓴다 */
export function LiveDrawIcon({ id, size, color }: { readonly id: 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse'; readonly size?: number; readonly color?: string }) {
  const [style] = useToolStyle(id)
  const Icon = COLORED[id]!
  return <Icon size={size} tint={color ?? style.color} />
}
