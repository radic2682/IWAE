import type { ReactNode } from 'react'

/**
 * 도구줄 아이콘: 20 칸 격자, 선 1.4, 둥근 끝·꼭짓점, 색은 currentColor.
 * 쪽 모양(세로 3.5–16.5)은 모든 쪽 아이콘이 같이 쓴다.
 */
export interface ToolIconProps {
  /** 한 변의 크기(px). 기본 18 */
  readonly size?: number
  readonly className?: string
  /** 선 굵기(20 칸 기준). 기본 1.4 — 작게 그리는 아이콘(닫기 14px)만 올려 쓴다 */
  readonly strokeWidth?: number
}

function make(name: string, body: ReactNode): (props: ToolIconProps) => ReactNode {
  const Icon = ({ size = 18, className, strokeWidth = 1.4 }: ToolIconProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className === undefined ? 'icn' : `icn ${className}`}
      aria-hidden="true"
    >
      {body}
    </svg>
  )
  Icon.displayName = name
  return Icon
}

export const HandToolIcon = make('HandToolIcon', <>
  <path d="M6.5 10.5V5.25a1.25 1.25 0 0 1 2.5 0V9.5" />
  <path d="M9 9.5V3.75a1.25 1.25 0 0 1 2.5 0V9.5" />
  <path d="M11.5 9.5V4.75a1.25 1.25 0 0 1 2.5 0V10" />
  <path d="M14 10V7.25a1.25 1.25 0 0 1 2.5 0V12a5.5 5.5 0 0 1-5.5 5.5h-.9a5 5 0 0 1-4.1-2.15L3.45 11.4a1.3 1.3 0 0 1 2.1-1.5L6.5 11" />
</>)
export const TextSelectIcon = make('TextSelectIcon', <>
  <path d="M7 3.5h1.25A1.75 1.75 0 0 1 10 5.25 1.75 1.75 0 0 1 11.75 3.5H13" />
  <path d="M7 16.5h1.25A1.75 1.75 0 0 0 10 14.75a1.75 1.75 0 0 0 1.75 1.75H13" />
  <path d="M10 5.25v9.5" />
  <path d="M8.25 10h3.5" />
</>)
export const RegionCaptureIcon = make('RegionCaptureIcon', <>
  <path d="M3.5 7.5V5a1.5 1.5 0 0 1 1.5-1.5h2.5" />
  <path d="M12.5 3.5H15A1.5 1.5 0 0 1 16.5 5v2.5" />
  <path d="M16.5 12.5V15a1.5 1.5 0 0 1-1.5 1.5h-2.5" />
  <path d="M7.5 16.5H5A1.5 1.5 0 0 1 3.5 15v-2.5" />
  <circle cx="10" cy="10" r="1.4" fill="currentColor" stroke="none" />
</>)
export const HighlighterIcon = make('HighlighterIcon', <>
  <path d="M12.9 3.1l4 4-6.4 6.4H7.5v-3z" />
  <path d="M7.5 10.5l-1.8 1.8 2 2 1.8-1.8" />
  <path d="M5.7 12.3L3.6 14.4h3.1" />
  <path d="M3.5 17.25h13" stroke="var(--icn-hl, #f2c230)" strokeWidth="2" />
</>)
export const BoxMemoIcon = make('BoxMemoIcon', <>
  <path d="M15.5 11.5V5A1.5 1.5 0 0 0 14 3.5H6A1.5 1.5 0 0 0 4.5 5v10A1.5 1.5 0 0 0 6 16.5h4.5z" />
  <path d="M10.5 16.5v-3.5a1.5 1.5 0 0 1 1.5-1.5h3.5" />
  <path d="M7.5 7.5h5M7.5 10.5h2.5" />
</>)
export const TextBoxIcon = make('TextBoxIcon', <>
  <rect x="3.5" y="4" width="13" height="12" rx="2" />
  <path d="M7 8h6M10 8v5" />
</>)
export const PenIcon = make('PenIcon', <>
  <path d="M12.75 4.25l3 3L7.5 15.5l-3.75.75.75-3.75z" />
  <path d="M11 6l3 3" />
</>)
/** 「그리기 도구 고르기」 꼬리표(아래 화살표). 기본 크기 14 */
export const PenCaretIcon = make('PenCaretIcon', <path d="M6 8l4 4 4-4" />)
export const EraserIcon = make('EraserIcon', <>
  <path d="M8.5 16.5h8" />
  <path d="M4.3 11.7l7-7a1.5 1.5 0 0 1 2.1 0l2.9 2.9a1.5 1.5 0 0 1 0 2.1L9.7 16.3a1.5 1.5 0 0 1-1.05.45H7.6a1.5 1.5 0 0 1-1.05-.45L4.3 13.8a1.5 1.5 0 0 1 0-2.1z" />
  <path d="M7.75 8.25l4 4" />
</>)
export const InsertImageIcon = make('InsertImageIcon', <>
  <path d="M16.5 10v5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V5A1.5 1.5 0 0 1 5 3.5h5" />
  <path d="M3.5 13.5l3.75-3.75 3 3 2-2 4.25 4.25" />
  <path d="M15 2.75v4.5M12.75 5h4.5" />
</>)
export const MarginWritingIcon = make('MarginWritingIcon', <>
  <rect x="7" y="5.5" width="6" height="9" rx="1" />
  <rect x="2.75" y="3" width="14.5" height="14" rx="2" strokeDasharray="1.5 2.1" />
</>)
export const ShowIcon = make('ShowIcon', <>
  <path d="M2.5 10S5.25 4.75 10 4.75 17.5 10 17.5 10 14.75 15.25 10 15.25 2.5 10 2.5 10z" />
  <circle cx="10" cy="10" r="2.25" />
</>)
export const ShowOpenNotesIcon = make('ShowOpenNotesIcon', <path d="M3.5 4.5h13l-5 6v4.75L8.5 16.5v-6z" />)
export const HideMarksIcon = make('HideMarksIcon', <>
  <path d="M8.1 5a8 8 0 0 1 1.9-.25C14.75 4.75 17.5 10 17.5 10a13 13 0 0 1-1.9 2.6M12.3 13.6a6.6 6.6 0 0 1-2.3 1.65C5.25 15.25 2.5 10 2.5 10a12.7 12.7 0 0 1 3-3.6" />
  <path d="M3.75 3.75l12.5 12.5" />
  <path d="M8.45 8.45a2.25 2.25 0 0 0 3.1 3.1" />
</>)
export const OnePageIcon = make('OnePageIcon', <rect x="5.25" y="3.5" width="9.5" height="13" rx="1.25" />)
export const TwoPagesIcon = make('TwoPagesIcon', <>
  <rect x="2.75" y="3.5" width="6.75" height="13" rx="1.25" />
  <rect x="10.5" y="3.5" width="6.75" height="13" rx="1.25" />
</>)
export const ThreePagesToolIcon = make('ThreePagesToolIcon', <>
  <rect x="1.75" y="3.5" width="4.9" height="13" rx="1" />
  <rect x="7.55" y="3.5" width="4.9" height="13" rx="1" />
  <rect x="13.35" y="3.5" width="4.9" height="13" rx="1" />
</>)
export const ContinuousIcon = make('ContinuousIcon', <>
  <rect x="4.5" y="3" width="11" height="6" rx="1.25" />
  <rect x="4.5" y="11" width="11" height="6" rx="1.25" />
</>)
export const SplitScreenIcon = make('SplitScreenIcon', <>
  <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
  <path d="M2.5 7h15M10 7v9.5" />
</>)
export const EditPagesIcon = make('EditPagesIcon', <>
  <rect x="3.5" y="3" width="5" height="6" rx="1" />
  <rect x="11.5" y="3" width="5" height="6" rx="1" />
  <rect x="3.5" y="11" width="5" height="6" rx="1" />
  <rect x="11.5" y="11" width="5" height="6" rx="1" fill="currentColor" fillOpacity=".35" />
</>)
export const SourceLinkIcon = make('SourceLinkIcon', <>
  <path d="M8.25 11.75l3.5-3.5" />
  <path d="M10.6 5.9l1.1-1.1a3.1 3.1 0 0 1 4.4 4.4L15 10.3" />
  <path d="M9.4 14.1l-1.1 1.1a3.1 3.1 0 0 1-4.4-4.4L5 9.7" />
</>)
export const CopyFileIcon = make('CopyFileIcon', <>
  <rect x="7" y="7" width="9.5" height="9.5" rx="1.5" />
  <path d="M13 4.5A1 1 0 0 0 12 3.5H5A1.5 1.5 0 0 0 3.5 5v7a1 1 0 0 0 1 1" />
</>)
export const VersionStackIcon = make('VersionStackIcon', <>
  <path d="M10 3.25l6.75 3.4L10 10.05 3.25 6.65z" />
  <path d="M3.25 10.1L10 13.5l6.75-3.4" />
  <path d="M3.25 13.45L10 16.85l6.75-3.4" />
</>)

/* ── 서식 띠(도구줄 아래 줄) 아이콘 ── */
/** 글자색: 「A」 — 아래 색 막대는 띠의 색 단추가 지금 색으로 그린다 */
export const TextColorIcon = make('TextColorIcon', <>
  <path d="M4.75 14.25L10 3.5l5.25 10.75" />
  <path d="M6.9 10.6h6.2" />
</>)
/** 채우기(페인트 통) */
export const FillBucketIcon = make('FillBucketIcon', <>
  <rect x="4.8" y="4.5" width="8.8" height="8.8" rx="1.5" transform="rotate(45 9.2 8.9)" />
  <path d="M3.2 8.9h12" />
  <path d="M16.7 11.9c1 1.3 1.6 2.1 1.6 2.9a1.6 1.6 0 0 1-3.2 0c0-.8.6-1.6 1.6-2.9z" />
</>)
/** 테두리(겹 네모) */
export const BorderBoxIcon = make('BorderBoxIcon', <>
  <rect x="3.5" y="3.5" width="13" height="13" rx="2.25" />
  <rect x="7" y="7" width="6" height="6" rx="1" />
</>)
/** 스포이트 */
export const EyedropperIcon = make('EyedropperIcon', <>
  <path d="M3.75 16.25l.6-2.9 7.2-7.2 2.3 2.3-7.2 7.2z" />
  <path d="M12.1 5.6l1.3-1.3a1.6 1.6 0 0 1 2.3 2.3l-1.3 1.3" />
</>)
export const LineToolIcon = make('LineToolIcon', <path d="M4.5 15.5l11-11" />)
export const ArrowToolIcon = make('ArrowToolIcon', <>
  <path d="M4.5 15.5l11-11" />
  <path d="M8.5 4.5h7v7" />
</>)
export const RectToolIcon = make('RectToolIcon', <rect x="3.5" y="5" width="13" height="10" rx="1.75" />)
export const EllipseToolIcon = make('EllipseToolIcon', <circle cx="10" cy="10" r="6.5" />)
export const RedactToolIcon = make('RedactToolIcon', <rect x="3.5" y="6" width="13" height="8" rx="1.5" fill="currentColor" fillOpacity=".35" />)
/** 화살촉 고르기: 없음 · 끝에 · 양쪽 */
export const HeadNoneIcon = make('HeadNoneIcon', <path d="M3.75 10h12.5" />)
export const HeadEndIcon = make('HeadEndIcon', <>
  <path d="M3.75 10h12.5" />
  <path d="M12.5 6.5L16 10l-3.5 3.5" />
</>)
export const HeadBothIcon = make('HeadBothIcon', <>
  <path d="M4 10h12" />
  <path d="M7.25 6.75L4 10l3.25 3.25" />
  <path d="M12.75 6.75L16 10l-3.25 3.25" />
</>)
/** 고른 것 지우기(휴지통) */
export const DeleteMarkIcon = make('DeleteMarkIcon', <>
  <path d="M4 6h12" />
  <path d="M8 6V4.25h4V6" />
  <path d="M5.5 6l.6 9.5a1 1 0 0 0 1 .95h5.8a1 1 0 0 0 1-.95L14.5 6" />
  <path d="M8.5 9v4.5M11.5 9v4.5" />
</>)
export const CloseXIcon = make('CloseXIcon', <path d="M5 5l10 10M15 5L5 15" />)
