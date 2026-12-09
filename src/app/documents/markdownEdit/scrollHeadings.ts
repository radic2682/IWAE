import { useEffect, useRef, useState, type RefObject } from 'react'
import type { ScrollbarHeading } from '../MarkdownScrollbar'

/** 원문(Markdown 글)의 제목들: `#` 제목과 밑줄(===, ---) 제목. 코드 울타리 안은 건너뛴다. lineTops[i] = i 번째 줄이 시작하는 높이 */
export function sourceHeadings(text: string, lineTops: readonly number[], offset: number): ScrollbarHeading[] {
  const lines = text.split('\n')
  const found: ScrollbarHeading[] = []
  let fence: string | null = null
  const clean = (value: string): string => value.replace(/[*_`~]/gu, '').replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1').trim()
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const fenceMark = /^[ ]{0,3}(`{3,}|~{3,})/u.exec(line)?.[1]
    if (fenceMark !== undefined) {
      if (fence === null) fence = fenceMark[0] ?? '`'
      else if (fenceMark.startsWith(fence)) fence = null
      continue
    }
    if (fence !== null) continue
    const atx = /^[ ]{0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/u.exec(line)
    if (atx !== null) {
      const title = clean(atx[2] ?? '')
      if (title !== '') found.push({ top: (lineTops[index] ?? 0) + offset, depth: atx[1]?.length ?? 1, title })
      continue
    }
    const next = lines[index + 1] ?? ''
    if (line.trim() !== '' && !/^\s*(?:[-*+>]|\d+[.)])\s/u.test(line) && /^[ ]{0,3}(?:=+|-+)[ \t]*$/u.test(next)) {
      found.push({ top: (lineTops[index] ?? 0) + offset, depth: next.trim().startsWith('=') ? 1 : 2, title: clean(line) })
    }
  }
  return found
}

/** 글 칸 안의 제목 요소들(h1~h6)을 스크롤 높이 기준으로 */
export function domHeadings(scroller: HTMLElement): ScrollbarHeading[] {
  const base = scroller.getBoundingClientRect().top - scroller.scrollTop
  const found: ScrollbarHeading[] = []
  for (const element of scroller.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
    const title = (element.textContent ?? '').replace(/\s+/gu, ' ').trim()
    if (title === '') continue
    found.push({ top: Math.round(element.getBoundingClientRect().top - base), depth: Number(element.tagName.slice(1)), title })
  }
  return found
}

/**
 * 글 칸의 제목 목록을 지켜 준다. 글이 바뀌거나(MutationObserver) 칸 · 그림 크기가 바뀌거나 배율(measureKey)이 바뀌면 잠깐 뒤에 다시 읽는다.
 * ready 가 바뀌면 칸이 새로 생긴 것으로 보고 다시 붙는다.
 */
export function useDomHeadings(scrollRef: RefObject<HTMLElement | null>, measureKey: unknown, ready: unknown = true): readonly ScrollbarHeading[] {
  const [headings, setHeadings] = useState<readonly ScrollbarHeading[]>([])
  useEffect(() => {
    const element = scrollRef.current
    if (element === null) { setHeadings([]); return undefined }
    let timer = 0
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule())
    const read = () => {
      timer = 0
      for (const child of Array.from(element.children)) resize?.observe(child)
      const next = domHeadings(element)
      setHeadings((current) => (current.length === next.length && current.every((item, index) => item.top === next[index]?.top && item.title === next[index]?.title && item.depth === next[index]?.depth) ? current : next))
    }
    function schedule() {
      if (timer !== 0) window.clearTimeout(timer)
      timer = window.setTimeout(read, 150)
    }
    read()
    const mutation = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule)
    mutation?.observe(element, { childList: true, subtree: true, characterData: true })
    resize?.observe(element)
    element.addEventListener('load', schedule, true)
    return () => {
      window.clearTimeout(timer)
      mutation?.disconnect()
      resize?.disconnect()
      element.removeEventListener('load', schedule, true)
    }
  }, [scrollRef, measureKey, ready])
  return headings
}

/** 아래 막대의 절 이동용: 읽기 화면과 같은 규칙(보이는 윗자리 + 48px 앞의 마지막 제목)으로 지금 절을 알리고, 요청이 오면 그 제목으로 간다 */
export function useSectionNav(
  scrollRef: RefObject<HTMLElement | null>,
  headings: readonly ScrollbarHeading[],
  onSectionsChange: ((current: number, count: number) => void) | undefined,
  request: { readonly index: number; readonly nonce: number } | null | undefined,
  ready = true,
): void {
  const headingsRef = useRef(headings)
  headingsRef.current = headings
  const notifyRef = useRef(onSectionsChange)
  notifyRef.current = onSectionsChange
  useEffect(() => {
    const element = scrollRef.current
    if (!ready || element === null) return
    let frame = 0
    const report = () => {
      frame = 0
      const list = headingsRef.current
      let current = 0
      for (let i = 0; i < list.length; i += 1) if (list[i]!.top <= element.scrollTop + 48) current = i
      notifyRef.current?.(list.length === 0 ? 0 : current, Math.max(list.length, 1))
    }
    const schedule = () => { if (frame === 0) frame = window.requestAnimationFrame(report) }
    report()
    element.addEventListener('scroll', schedule, { passive: true })
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame)
      element.removeEventListener('scroll', schedule)
    }
  }, [scrollRef, headings, ready])
  const handled = useRef<number | null>(request?.nonce ?? null)
  useEffect(() => {
    if (request == null || handled.current === request.nonce) return
    handled.current = request.nonce
    const target = headingsRef.current[request.index]
    if (target !== undefined) scrollRef.current?.scrollTo({ top: Math.max(target.top - 16, 0) })
  }, [request, scrollRef])
}
