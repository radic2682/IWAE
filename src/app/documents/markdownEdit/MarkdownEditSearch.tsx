import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { MarkdownSearchPanel, hitsAt, searchPositions, type MarkdownSearchHit } from '../MarkdownSearchPanel'
import { findInArticle, sourceFindBoxes } from './findInEditor'

const HIT = 'md-find'
const ACTIVE = 'md-find-active'

/** 이름 하나를 여러 칸이 같이 쓴다: 저마다 제 자리만 넣고 뺀다 */
function paint(name: string, ranges: readonly Range[]): () => void {
  if (typeof Highlight === 'undefined' || typeof CSS === 'undefined' || CSS.highlights === undefined) return () => undefined
  let highlight = CSS.highlights.get(name)
  if (highlight === undefined) {
    highlight = new Highlight()
    if (name === ACTIVE) highlight.priority = 1
    CSS.highlights.set(name, highlight)
  }
  const target = highlight
  for (const range of ranges) target.add(range)
  return () => { for (const range of ranges) target.delete(range) }
}

/** 찾은 것 하나하나로 가고 칠하는 방법(「편집」과 「원문」이 다르다) */
interface Found {
  /** 찾을 글이 화면에 있었는가(편집기가 아직 뜨는 중이면 아니다) */
  readonly ready: boolean
  readonly hits: readonly MarkdownSearchHit[]
  /** 지금 보는 자리 이후의 첫 결과(없으면 처음) */
  readonly first: number
  show(active: number): () => void
  reveal(index: number): void
}

const EMPTY: Found = { ready: false, hits: [], first: -1, show: () => () => undefined, reveal: () => undefined }

function findIn(body: HTMLElement, query: string): Found {
  if (query.trim() === '') return EMPTY
  const length = query.trim().length
  const area = body.querySelector<HTMLTextAreaElement>('.md-source-area')
  if (area !== null) {
    const positions = searchPositions(area.value, query)
    const boxes = sourceFindBoxes(area, positions, length)
    const next = boxes.find((box) => box.top >= area.scrollTop)
    return {
      ready: true,
      hits: hitsAt(area.value, positions, length),
      first: positions.length === 0 ? -1 : next?.hit ?? 0,
      show: (active) => {
        const host = area.parentElement
        if (host === null) return () => undefined
        const layer = document.createElement('div')
        layer.className = 'md-find-layer'
        layer.setAttribute('aria-hidden', 'true')
        const sheet = document.createElement('div')
        for (const box of boxes) {
          const mark = document.createElement('span')
          mark.className = box.hit === active ? 'md-find-box md-find-box-active' : 'md-find-box'
          Object.assign(mark.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
          sheet.append(mark)
        }
        layer.append(sheet)
        host.append(layer)
        const follow = () => { sheet.style.transform = `translateY(${-area.scrollTop}px)` }
        follow()
        area.addEventListener('scroll', follow, { passive: true })
        return () => { area.removeEventListener('scroll', follow); layer.remove() }
      },
      reveal: (index) => {
        const box = boxes.find((item) => item.hit === index)
        if (box !== undefined) area.scrollTop = box.top - area.clientHeight / 2
      },
    }
  }
  const article = body.querySelector<HTMLElement>('.ProseMirror')
  if (article === null) return EMPTY
  const { text, positions, ranges } = findInArticle(article, query)
  const top = body.getBoundingClientRect().top
  const next = ranges.findIndex((range) => (range.getBoundingClientRect?.().top ?? 0) >= top)
  return {
    ready: true,
    hits: hitsAt(text, positions, length),
    first: ranges.length === 0 ? -1 : Math.max(next, 0),
    show: (active) => {
      const clearAll = paint(HIT, ranges)
      const clearActive = paint(ACTIVE, ranges.slice(Math.max(active, 0), active + 1))
      return () => { clearAll(); clearActive() }
    },
    reveal: (index) => { ranges[index]?.startContainer.parentElement?.scrollIntoView?.({ block: 'center' }) },
  }
}

/**
 * 편집 · 원문 · 나란히 화면의 「이 문서」 검색. 왼쪽 바의 검색 칸은 읽기 화면과 같고, 찾은 자리는 편집 중인 글을 바꾸지 않고 위에 칠한다.
 * 나란히 화면은 원문 쪽에서 찾는다
 */
export function MarkdownEditSearch({ slot, bodyRef, query, onQueryChange, layoutKey }: {
  readonly slot: HTMLElement
  readonly bodyRef: RefObject<HTMLElement | null>
  readonly query: string
  readonly onQueryChange: (query: string) => void
  /** 화면 방식 · 배율처럼 글은 그대로여도 자리가 바뀌는 값 */
  readonly layoutKey: string
}) {
  const [found, setFound] = useState<Found>(EMPTY)
  const [active, setActive] = useState(-1)
  const lastQuery = useRef('')
  useEffect(() => {
    const body = bodyRef.current
    if (body === null) return undefined
    let timer = 0
    const refresh = () => {
      timer = 0
      const next = findIn(body, query)
      setFound(next)
      if (lastQuery.current !== query) {
        // 검색어를 바꿨을 때만 그 자리로 간다. 글을 고치는 동안에는 화면을 옮기지 않는다
        if (!next.ready && query.trim() !== '') return
        lastQuery.current = query
        setActive(next.first)
        next.reveal(next.first)
      } else {
        setActive((value) => Math.min(value, next.hits.length - 1))
      }
    }
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 150)
    }
    schedule()
    const isOwn = (node: Node) => node instanceof Element && node.closest('.md-find-layer') !== null
    const observer = new MutationObserver((records) => {
      const own = records.every((record) => isOwn(record.target)
        || (record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].every((node) => node instanceof Element && node.classList.contains('md-find-layer'))))
      if (!own) schedule()
    })
    observer.observe(body, { childList: true, subtree: true, characterData: true })
    body.addEventListener('input', schedule)
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    resize?.observe(body)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      body.removeEventListener('input', schedule)
      resize?.disconnect()
    }
  }, [bodyRef, query, layoutKey])
  useEffect(() => found.show(active), [found, active])
  return createPortal(
    <MarkdownSearchPanel
      query={query}
      onQueryChange={onQueryChange}
      hits={found.hits}
      activeIndex={active}
      // 고치던 글에서 커서를 빼앗지 않는다: Ctrl+F 를 눌렀을 때만 검색 칸으로 간다
      autoFocus={false}
      onSelect={(index) => { setActive(index); found.reveal(index) }}
    />,
    slot,
  )
}
