import { isRedaction, type PdfOverlay } from '../../core/pdfOverlays'
import { markdownPaperOf } from './MarkdownWriteLayer'

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** 글자 조각이 아니라 통째로 가리는 것(그림·수식·도표) */
const WHOLE = 'img, svg, canvas, video, .katex, .md-image-blocked'
const COVER = '\u2588'

/**
 * 인쇄할 Markdown 본문. 종이에서는 글이 다시 흘러 화면의 가리기 상자를 그대로 얹을 수 없으므로,
 * 상자에 닿은 글자를 검은 칸(█)으로 바꾸고 닿은 그림·수식은 같은 크기의 검은 상자로 바꾼다. 원래 글자는 남지 않는다.
 * 화면의 article 은 건드리지 않는다.
 */
export function redactedMarkdownHtml(article: HTMLElement, overlays: readonly PdfOverlay[], zoom: number): string {
  const redactions = overlays.filter(isRedaction)
  if (redactions.length === 0) return article.innerHTML
  const paper = markdownPaperOf(article, zoom)
  const origin = article.getBoundingClientRect()
  const boxes = redactions.map((item): Box => {
    const left = origin.left + paper.left + item.x * paper.scale
    const top = origin.top - article.scrollTop + paper.top + item.y * paper.scale
    return { left, top, right: left + item.w * paper.scale, bottom: top + item.h * paper.scale }
  })
  const covered = (rect: Box) => boxes.some((box) => Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 0.5 && Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 1)

  const copy = article.cloneNode(true) as HTMLElement
  const originals = [...article.querySelectorAll<HTMLElement>('*')]
  const copies = [...copy.querySelectorAll<HTMLElement>('*')]
  const texts = textNodes(article)
  const copiedTexts = textNodes(copy)

  // 자리를 모두 화면의 원본에서 잰 뒤에 사본을 고친다
  const range = document.createRange()
  const hits = texts.map((node) => {
    range.selectNodeContents(node)
    if (![...range.getClientRects()].some(covered)) return null
    let text = ''
    let at = 0
    for (const char of node.data) {
      range.setStart(node, at)
      range.setEnd(node, at + char.length)
      text += char !== '\n' && [...range.getClientRects()].some(covered) ? COVER : char
      at += char.length
    }
    return text === node.data ? null : text
  })
  const whole = originals.map((element) => (element.matches(WHOLE) && element.parentElement?.closest(WHOLE) == null && covered(element.getBoundingClientRect()) ? element.getBoundingClientRect() : null))

  hits.forEach((text, index) => {
    if (text === null) return
    const node = copiedTexts[index]!
    // 가린 글자를 담은 링크·설명은 주소와 풍선말에도 내용이 남지 않게 뗀다
    for (let parent = node.parentElement; parent !== null && parent !== copy; parent = parent.parentElement) {
      for (const name of ['href', 'title', 'aria-label', 'data-label']) parent.removeAttribute(name)
    }
    const parts = text.split(/(\u2588+)/u).filter((part) => part !== '')
    node.replaceWith(...parts.map((part) => {
      if (!part.startsWith(COVER)) return document.createTextNode(part)
      const cover = document.createElement('span')
      cover.className = 'iwae-print-redacted'
      cover.textContent = part
      return cover
    }))
  })
  whole.forEach((rect, index) => {
    if (rect === null) return
    const cover = document.createElement('span')
    cover.className = 'iwae-print-redacted-box'
    // 바탕색은 인쇄에서 빠질 수 있어 테두리로 채운다
    cover.style.width = `${rect.width / paper.scale}px`
    cover.style.borderTopWidth = `${rect.height / paper.scale}px`
    copies[index]!.replaceWith(cover)
  })
  return copy.innerHTML
}

function textNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode() !== null) nodes.push(walker.currentNode as Text)
  return nodes
}
