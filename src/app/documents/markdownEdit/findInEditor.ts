import { searchPositions } from '../MarkdownSearchPanel'

/** 편집 칸에서 찾은 자리들. 편집 중인 글(DOM · 글 칸)은 건드리지 않고 자리만 잰다 */
export interface EditorFind {
  /** 찾은 글이 들어 있는 전체 글(결과 목록의 앞뒤 글에 쓴다) */
  readonly text: string
  readonly positions: readonly number[]
}

const BLOCKS = 'p, li, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote'

/** 「편집」 화면의 글과 자리. 블록 사이에는 줄바꿈을 넣어 두 문단에 걸친 글을 찾은 것으로 치지 않는다 */
export function findInArticle(article: HTMLElement, query: string): EditorFind & { readonly ranges: readonly Range[] } {
  const nodes: { readonly node: Text; readonly start: number }[] = []
  let text = ''
  let block: Element | null = null
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement
    // 코드 언어 이름처럼 글이 아닌 표시는 뺀다
    if (parent === null || parent.closest('[contenteditable="false"]') !== null) continue
    const own = parent.closest(BLOCKS)
    if (own !== block && text !== '') text += '\n'
    block = own
    nodes.push({ node, start: text.length })
    text += node.data
  }
  const positions = searchPositions(text, query)
  const length = query.trim().length
  /** 글 자리 → 그 자리의 글 노드(끝 자리는 앞 노드의 끝으로) */
  const pointAt = (offset: number, end: boolean) => {
    let low = 0
    let high = nodes.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (end ? nodes[middle]!.start < offset : nodes[middle]!.start <= offset) low = middle
      else high = middle - 1
    }
    const found = nodes[low]!
    return { node: found.node, offset: Math.min(offset - found.start, found.node.data.length) }
  }
  const ranges = positions.map((at) => {
    const range = document.createRange()
    const from = pointAt(at, false)
    const to = pointAt(at + length, true)
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
    return range
  })
  return { text, positions, ranges }
}

export interface FindBox { readonly hit: number; readonly left: number; readonly top: number; readonly width: number; readonly height: number }

const COPIED = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'tabSize', 'wordBreak', 'overflowWrap', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const

/** 「원문」 글 칸에서 찾은 자리의 상자들(글 칸 안쪽 좌표). 글 칸은 일부만 칠할 수 없어서, 같은 글꼴 · 폭의 숨은 칸에서 잰다 */
export function sourceFindBoxes(area: HTMLTextAreaElement, positions: readonly number[], length: number): FindBox[] {
  if (positions.length === 0) return []
  const computed = getComputedStyle(area)
  const mirror = document.createElement('div')
  mirror.setAttribute('aria-hidden', 'true')
  mirror.className = 'md-source-mirror'
  for (const name of COPIED) mirror.style[name] = computed[name]
  mirror.style.width = `${area.clientWidth}px`
  const node = document.createTextNode(area.value)
  mirror.append(node)
  document.body.append(mirror)
  try {
    const origin = mirror.getBoundingClientRect()
    return positions.flatMap((at, hit) => {
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + length)
      return Array.from(range.getClientRects(), (rect) => ({ hit, left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height }))
    })
  } finally {
    mirror.remove()
  }
}
