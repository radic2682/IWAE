import type { ReactNode } from 'react'
/**
 * 문서 칸 ↔ 노트 칸 이어짐 표시 아이콘: 20 칸 격자, 선 1.6, 둥근 끝·꼭짓점, 색은 currentColor.
 * TrayIcon = 받는 쪽(받은편지함 상자 + 안으로 내려오는 화살표), ArrowIcon = 문서 칩에서 노트 칩으로 가는 화살표.
 */
export interface LinkIconProps {
  /** 한 변의 크기(px) */
  readonly size?: number
}

function frame(size: number, body: ReactNode) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {body}
    </svg>
  )
}

export function TrayIcon({ size = 14 }: LinkIconProps) {
  return frame(size, <>
    <path d="M3.5 11.5h3.75l1.25 2h3l1.25-2h3.75" />
    <path d="M3.5 11.5V15a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-3.5l-2.1-6.1A1.5 1.5 0 0 0 13 4.5H7a1.5 1.5 0 0 0-1.4.9z" fill="currentColor" fillOpacity=".2" />
    <path d="M10 6.5v3.5M8.5 8.5 10 10l1.5-1.5" />
  </>)
}

export function ArrowIcon({ size = 13 }: LinkIconProps) {
  return frame(size, <path d="M4 10h11M11 6l4 4-4 4" />)
}
