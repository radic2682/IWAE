// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { printedPageWithOverlays } from './pdfPrint'
import { createImageBox, createLine, createShape, createTextBox, type PdfOverlay } from '../../core/pdfOverlays'

const src = `.iwae/pdf-images/${'e'.repeat(64)}.png`
const print = (items: readonly PdfOverlay[]) => printedPageWithOverlays(document.createElement('img'), items, [612, 792], 190, 277, new Map([[src, 'blob:x']]))
const at = { x: 10, y: 10 }
const to = { x: 110, y: 60 }

describe('인쇄에 도형 넣기', () => {
  it('네모·동그라미를 화면처럼 칠하고 점선을 따른다', () => {
    const wrap = print([createShape(0, 'rect', at, to, { fill: true, color: '#1a73e8', dashed: true }), createShape(0, 'ellipse', at, to, { dotted: true })])
    const rect = wrap.querySelector('svg rect')!
    expect(rect.getAttribute('width')).toBe('100')
    expect(rect.getAttribute('fill')).toBe('#1a73e8')
    expect(rect.getAttribute('fill-opacity')).toBe('0.14')
    expect(rect.getAttribute('stroke-dasharray')).toBe('6 4')
    const ellipse = wrap.querySelector('svg ellipse')!
    expect(ellipse.getAttribute('fill')).toBe('none')
    expect(ellipse.getAttribute('rx')).toBe('50')
    expect(ellipse.getAttribute('stroke-linecap')).toBe('round')
    expect(ellipse.getAttribute('stroke-dasharray')).toBe('0.01 4.4')
  })

  it('가리기는 불투명한 검정으로 그림·글 상자·선보다 위에 찍는다', () => {
    const wrap = print([createShape(0, 'redact', at, to), createImageBox(0, 0, 0, 200, 200, src), createTextBox(0, 20, 20, { text: '비밀' }), createLine(0, at, to)])
    const top = wrap.lastElementChild!
    expect(top.tagName.toLowerCase()).toBe('svg')
    const redact = top.querySelector('rect')!
    expect(redact.getAttribute('fill')).toBe('#000000')
    expect(redact.getAttribute('fill-opacity')).toBeNull()
    expect(redact.getAttribute('opacity')).toBeNull()
    expect(redact.getAttribute('rx')).toBeNull()
    expect(wrap.querySelectorAll('svg rect')).toHaveLength(1)
  })

  it('선의 시작 화살촉과 짧은 점선을 찍는다', () => {
    const wrap = print([createLine(0, at, to, { arrow: true, arrowStart: true, dotted: true })])
    expect(wrap.querySelectorAll('svg polyline')).toHaveLength(2)
    expect(wrap.querySelector('svg line')!.getAttribute('stroke-dasharray')).toBe('0.01 4.4')
  })
})
