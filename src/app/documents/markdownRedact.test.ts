// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createShape } from '../../core/pdfOverlays'
import { redactedMarkdownHtml } from './markdownRedact'

const original = Range.prototype.getClientRects
afterEach(() => { Range.prototype.getClientRects = original; vi.restoreAllMocks() })

/** 글자 하나가 10 × 20 인 한 줄 배치: 블록마다 한 줄 */
function layout(article: HTMLElement) {
  const rect = (x: number, y: number, w: number, h: number) => ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }) as DOMRect
  article.getBoundingClientRect = () => rect(0, 0, 820, 600)
  ;[...article.children].forEach((block, row) => {
    ;(block as HTMLElement).getBoundingClientRect = () => rect(56, row * 20, 700, 20)
    for (const inner of block.querySelectorAll('*')) (inner as HTMLElement).getBoundingClientRect = () => rect(56, row * 20, 40, 20)
  })
  Range.prototype.getClientRects = function rects(this: Range) {
    const block = [...article.children].findIndex((child) => child.contains(this.startContainer))
    const before = document.createRange()
    before.setStart(article.children[block]!, 0)
    before.setEnd(this.startContainer, this.startOffset)
    return [rect(56 + before.toString().length * 10, block * 20, this.toString().length * 10, 20)] as unknown as DOMRectList
  }
}

const box = (x: number, y: number, w: number, h: number) => createShape(0, 'redact', { x, y }, { x: x + w, y: y + h })

describe('Markdown 가리기 인쇄', () => {
  it('상자에 닿은 글자만 검은 칸으로 바꾸고 원래 글자·주소를 남기지 않는다', () => {
    const article = document.createElement('article')
    article.innerHTML = '<p>name <a href="mailto:kim@example.com" title="kim">KIM</a> end</p><p>KIM two</p>'
    document.body.append(article)
    layout(article)
    const before = article.innerHTML
    const html = redactedMarkdownHtml(article, [box(106, 2, 30, 16)], 100)
    expect(html).toBe('<p>name <a><span class="iwae-print-redacted">███</span></a> end</p><p>KIM two</p>')
    expect(article.innerHTML).toBe(before)
  })

  it('그림은 같은 크기의 검은 상자로 바꾼다', () => {
    const article = document.createElement('article')
    article.innerHTML = '<p><img src="secret.png" alt="secret"></p>'
    document.body.append(article)
    layout(article)
    const html = redactedMarkdownHtml(article, [box(60, 2, 10, 10)], 100)
    expect(html).not.toContain('secret')
    expect(html).toContain('iwae-print-redacted-box')
  })

  it('가리기 상자가 없으면 그대로다', () => {
    const article = document.createElement('article')
    article.innerHTML = '<p>text</p>'
    expect(redactedMarkdownHtml(article, [createShape(0, 'rect', { x: 0, y: 0 }, { x: 9, y: 9 })], 100)).toBe('<p>text</p>')
  })
})
