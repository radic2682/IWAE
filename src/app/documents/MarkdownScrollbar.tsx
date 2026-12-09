import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'

/**
 * Markdown 오른쪽 가장자리 막대(읽기 화면과 같은 모양: .pdf-scrollbar .markdown-scrollbar).
 * 스크롤 상자(scrollRef)와 제목 목록만 받는다 — 상자가 무엇이든(글 칸 · 편집기 · 원문 글 칸) 같은 막대가 붙는다.
 * 엄지 끌기 · 줄 누르기 · 막대 위 휠 · 제목 눈금(1~3단계)과 마우스를 올리면 펼쳐지는 제목 칸(누르면 그 제목으로).
 * 막대는 가장 가까운 position: relative/absolute 조상 안 오른쪽 끝에 붙는다.
 */
export interface ScrollbarHeading {
  /** 스크롤 상자 안에서의 높이(scrollTop 과 같은 단위) */
  readonly top: number
  /** 1~6 */
  readonly depth: number
  readonly title: string
}

export interface MarkdownScrollbarProps {
  readonly scrollRef: RefObject<HTMLElement | null>
  readonly headings: readonly ScrollbarHeading[]
  /** 바뀌면 다시 잰다(글이 바뀌었거나 배율이 바뀌었을 때) */
  readonly measureKey?: unknown
}

interface Box {
  readonly top: number
  readonly height: number
  readonly client: number
}

const EMPTY: Box = { top: 0, height: 0, client: 0 }
const MIN_THUMB = 28

/** 눈금 · 제목 칸 배치(읽기 화면과 같은 규칙): 1~3단계, 같은 자리는 하나만, 제목 글자는 큰 단계부터 겹치지 않게 */
export function placeScrollbarMarks(headings: readonly ScrollbarHeading[], height: number, trackHeight: number) {
  const seen = new Set<number>()
  const marks = headings.flatMap((heading, index) => {
    if (heading.depth > 3) return []
    const y = Math.round((heading.top / Math.max(height, 1)) * trackHeight)
    if (seen.has(y) || seen.has(y - 1) || seen.has(y + 1)) return []
    seen.add(y)
    return [{ heading: { ...heading, level: heading.depth - 1 }, y, index }]
  })
  const labels: typeof marks = []
  for (const mark of [...marks].sort((a, b) => a.heading.level - b.heading.level || a.index - b.index)) {
    if (labels.some((other) => Math.abs(other.y - mark.y) < 19)) continue
    labels.push(mark)
  }
  labels.sort((a, b) => a.y - b.y)
  return { marks, labels }
}

export function MarkdownScrollbar({ scrollRef, headings, measureKey }: MarkdownScrollbarProps) {
  const [box, setBox] = useState<Box>(EMPTY)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const frame = useRef(0)

  const measure = useCallback(() => {
    const element = scrollRef.current
    if (element === null) return
    setBox((current) => (current.top === element.scrollTop && current.height === element.scrollHeight && current.client === element.clientHeight
      ? current
      : { top: element.scrollTop, height: element.scrollHeight, client: element.clientHeight }))
  }, [scrollRef])
  const schedule = useCallback(() => {
    if (frame.current !== 0) return
    frame.current = requestAnimationFrame(() => { frame.current = 0; measure() })
  }, [measure])

  useEffect(() => {
    const element = scrollRef.current
    if (element === null) return undefined
    measure()
    element.addEventListener('scroll', schedule, { passive: true })
    // 그림이 늦게 불러와져 높이가 바뀌는 것도 잡는다(load 는 거품이 없어서 캡처로)
    element.addEventListener('load', schedule, true)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    observer?.observe(element)
    for (const child of Array.from(element.children)) observer?.observe(child)
    // 글이 바뀌면(자식이 갈아 끼워져도) 높이를 다시 잰다
    const mutation = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      for (const child of Array.from(element.children)) observer?.observe(child)
      schedule()
    })
    mutation?.observe(element, { childList: true, subtree: true, characterData: true })
    window.addEventListener('resize', schedule)
    return () => {
      mutation?.disconnect()
      cancelAnimationFrame(frame.current)
      frame.current = 0
      element.removeEventListener('scroll', schedule)
      element.removeEventListener('load', schedule, true)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [scrollRef, measure, schedule])
  // 글 · 배율이 바뀌면 바뀐 배치로 다시 잰다
  useEffect(() => { schedule() }, [measureKey, headings, schedule])

  const trackHeight = trackRef.current?.clientHeight ?? box.client
  const thumbHeight = Math.max((box.client / Math.max(box.height, 1)) * trackHeight, MIN_THUMB)
  const thumbTop = (box.top / Math.max(box.height - box.client, 1)) * (trackHeight - thumbHeight)
  const { marks, labels } = useMemo(() => placeScrollbarMarks(headings, box.height, trackHeight), [headings, box.height, trackHeight])
  let current = -1
  for (const mark of marks) if (mark.heading.top <= box.top + 24) current = mark.index

  const scrollToTrack = (clientY: number, grabOffset: number) => {
    const track = trackRef.current?.getBoundingClientRect()
    const element = scrollRef.current
    if (track === undefined || element === null || track.height <= 0) return
    const thumb = Math.max((element.clientHeight / element.scrollHeight) * track.height, MIN_THUMB)
    const ratio = (clientY - track.top - grabOffset) / Math.max(track.height - thumb, 1)
    element.scrollTop = Math.min(Math.max(ratio, 0), 1) * (element.scrollHeight - element.clientHeight)
  }
  const jump = (heading: ScrollbarHeading) => scrollRef.current?.scrollTo({ top: Math.max(heading.top - 16, 0) })

  if (box.height <= box.client + 1) return null
  return (
    <div
      ref={trackRef}
      className="pdf-scrollbar markdown-scrollbar"
      aria-hidden="true"
      onWheel={(event) => { if (!event.ctrlKey && scrollRef.current !== null) scrollRef.current.scrollTop += event.deltaY }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        const onThumb = (event.target as Element).closest('.markdown-scrollbar-thumb') !== null
        const thumbRect = (event.currentTarget.querySelector('.markdown-scrollbar-thumb') as HTMLElement | null)?.getBoundingClientRect()
        const grab = onThumb && thumbRect !== undefined ? event.clientY - thumbRect.top : thumbHeight / 2
        event.currentTarget.setPointerCapture?.(event.pointerId)
        scrollToTrack(event.clientY, grab)
        const move = (moveEvent: PointerEvent) => scrollToTrack(moveEvent.clientY, grab)
        const end = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', end)
          window.removeEventListener('pointercancel', end)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', end)
        window.addEventListener('pointercancel', end)
      }}
    >
      <span className="markdown-scrollbar-thumb" style={{ height: `${thumbHeight}px`, transform: `translateY(${thumbTop}px)` }} />
      {marks.map(({ heading, y, index }) => (
        <i
          key={`${index}:${heading.title}`}
          className={`pdf-scrollbar-mark pdf-scrollbar-mark-${heading.level}`}
          style={{ top: `${y}px` }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.stopPropagation()
            jump(heading)
          }}
        />
      ))}
      {labels.length > 0 ? (
        <div className="pdf-scrollbar-labels">
          {labels.map(({ heading, y, index }) => (
            <button
              key={`${index}:${heading.title}`}
              type="button"
              tabIndex={-1}
              className={['pdf-scrollbar-label', `pdf-scrollbar-label-${heading.level}`, index === current ? 'pdf-scrollbar-label-current' : ''].filter(Boolean).join(' ')}
              style={{ top: `${y}px` }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                event.stopPropagation()
                jump(heading)
              }}
            >
              <span className="pdf-scrollbar-label-title">{heading.title}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
