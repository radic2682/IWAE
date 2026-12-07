/**
 * 글 칸(textarea)의 줄마다 위에서부터의 높이(px). 긴 줄이 접혀 여러 줄이 되므로, 같은 글꼴 · 폭의 숨은 칸에 줄을 그려 잰다.
 * 나란히 보기에서 원문 줄과 미리보기 블록의 스크롤을 맞출 때만 쓴다.
 */
const COPIED = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'tabSize', 'wordBreak', 'overflowWrap', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const

let cache: { readonly text: string; readonly width: number; readonly font: string; readonly tops: readonly number[] } | null = null

export function measureLineTops(area: HTMLTextAreaElement, text: string): readonly number[] {
  const width = area.clientWidth
  const computed = getComputedStyle(area)
  const font = `${computed.fontFamily}|${computed.fontSize}|${computed.lineHeight}`
  if (cache !== null && cache.text === text && cache.width === width && cache.font === font) return cache.tops
  const mirror = document.createElement('div')
  mirror.setAttribute('aria-hidden', 'true')
  mirror.className = 'md-source-mirror'
  for (const name of COPIED) mirror.style[name] = computed[name]
  mirror.style.width = `${width}px`
  document.body.appendChild(mirror)
  try {
    const lines = text.split('\n')
    const fragment = document.createDocumentFragment()
    for (const line of lines) {
      const row = document.createElement('div')
      row.textContent = line === '' ? '​' : line
      fragment.appendChild(row)
    }
    mirror.appendChild(fragment)
    const origin = Number.parseFloat(computed.paddingTop) || 0
    const tops = Array.from(mirror.children, (row) => (row as HTMLElement).offsetTop - origin)
    cache = { text, width, font, tops }
    return tops
  } finally {
    mirror.remove()
  }
}
