// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { paperSizeMm, printSheet, rangeText, resolveOrientation } from './pdfPrint'

describe('인쇄 용지', () => {
  it('자동 방향은 쪽 모양을 따른다', () => {
    expect(resolveOrientation('auto', [842, 595])).toBe('landscape')
    expect(resolveOrientation('auto', [595, 842])).toBe('portrait')
    expect(resolveOrientation('auto', undefined)).toBe('portrait')
    expect(resolveOrientation('portrait', [842, 595])).toBe('portrait')
  })
  it('가로면 용지 폭·높이를 바꾼다', () => {
    expect(paperSizeMm('A4', 'portrait')).toEqual([210, 297])
    expect(paperSizeMm('A4', 'landscape')).toEqual([297, 210])
  })
  it('여백은 종이 가운데에 자리가 남게 줄인다', () => {
    expect(printSheet({ paper: 'A4', orientation: 'auto', marginMm: 10 }, [842, 595])).toEqual({ widthMm: 297, heightMm: 210, marginMm: 10 })
    expect(printSheet({ paper: 'A4', orientation: 'portrait', marginMm: 400 }, undefined).marginMm).toBe(95)
  })
  it('찍을 장은 이어진 것끼리 묶는다', () => {
    expect(rangeText([0, 1, 2, 4, 6, 7])).toBe('1-3,5,7-8')
    expect(rangeText([3])).toBe('4')
  })
})

import { printedPageWithOverlays } from './pdfPrint'
import { createLine, createTextBox } from '../../core/pdfOverlays'

describe('인쇄에 PDF 위 편집 넣기', () => {
  it('그림 크기에 맞춘 상자 위에 글 상자·선을 쪽 비율로 얹는다', () => {
    const image = document.createElement('img')
    const text = createTextBox(0, 61.2, 79.2, { text: '검토', size: 12, w: 122.4 })
    const line = createLine(0, { x: 0, y: 0 }, { x: 612, y: 792 }, { arrow: true })
    // 용지 칸 190×277mm, 쪽 612×792pt → 폭에 맞춰 190mm 쪽
    const wrap = printedPageWithOverlays(image, [text, line], [612, 792], 190, 277)
    expect(wrap.style.width).toBe('190mm')
    expect(Number.parseFloat(wrap.style.height)).toBeCloseTo(190 * 792 / 612, 3)
    const printed = wrap.querySelector<HTMLElement>('.iwae-print-text')!
    expect(printed.textContent).toBe('검토')
    expect(printed.style.left).toBe('10%')
    expect(printed.style.top).toBe('10%')
    expect(printed.style.width).toBe('20%')
    expect(Number.parseFloat(printed.style.fontSize)).toBeCloseTo(12 * 190 / 612, 3)
    expect(wrap.querySelector('svg line')).not.toBeNull()
    expect(wrap.querySelector('svg polyline')).not.toBeNull()
  })

  it('쪽이 칸보다 길면 높이에 맞춘다', () => {
    const wrap = printedPageWithOverlays(document.createElement('img'), [createTextBox(0, 0, 0, { text: 'x' })], [612, 792], 190, 100)
    expect(Number.parseFloat(wrap.style.height)).toBeCloseTo(100, 3)
    expect(Number.parseFloat(wrap.style.width)).toBeCloseTo(100 * 612 / 792, 3)
  })

  it('글꼴·소수 크기·배경색·테두리색도 인쇄에 그대로 간다', () => {
    const box = createTextBox(0, 10, 10, { text: '원문처럼', size: 9.5, w: 100, font: 'batang', fill: '#cde8ff', border: true, borderColor: '#e4572e', color: '#222222' })
    const wrap = printedPageWithOverlays(document.createElement('img'), [box], [612, 792], 190, 277)
    const printed = wrap.querySelector<HTMLElement>('.iwae-print-text')!
    expect(printed.style.fontFamily).toContain('Batang')
    expect(Number.parseFloat(printed.style.fontSize)).toBeCloseTo(9.5 * 190 / 612, 3)
    expect(printed.style.background).toContain('rgb(205, 232, 255)')
    expect(printed.className).toContain('iwae-print-text-border')
    expect(printed.style.borderColor).toBe('rgb(228, 87, 46)')
    const plain = printedPageWithOverlays(document.createElement('img'), [createTextBox(0, 0, 0, { text: 'x' })], [612, 792], 190, 277).querySelector<HTMLElement>('.iwae-print-text')!
    expect(plain.style.fontFamily).toContain('Malgun Gothic')
    expect(plain.style.borderColor).toBe('')
  })
})

import { createImageBox } from '../../core/pdfOverlays'

describe('인쇄에 그림 상자 넣기', () => {
  const src = `.iwae/pdf-images/${'d'.repeat(64)}.png`

  it('그림 상자를 쪽 비율 자리·크기로 찍고 선·글 상자보다 먼저(아래에) 넣는다', () => {
    const box = createImageBox(0, 61.2, 79.2, 122.4, 158.4, src, '화면')
    const text = createTextBox(0, 10, 10, { text: '메모' })
    const wrap = printedPageWithOverlays(document.createElement('img'), [text, box], [612, 792], 190, 277, new Map([[src, 'blob:shot']]))
    const printed = wrap.querySelector<HTMLImageElement>('img.iwae-print-image')!
    expect(printed.getAttribute('src')).toBe('blob:shot')
    expect(printed.alt).toBe('화면')
    expect(printed.style.left).toBe('10%')
    expect(printed.style.top).toBe('10%')
    expect(printed.style.width).toBe('20%')
    expect(printed.style.height).toBe('20%')
    const svg = wrap.querySelector('svg')!
    const textElement = wrap.querySelector('.iwae-print-text')!
    expect(printed.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(printed.compareDocumentPosition(textElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('그림을 읽지 못했으면 그 그림 상자만 건너뛴다', () => {
    const box = createImageBox(0, 0, 0, 50, 50, src)
    const wrap = printedPageWithOverlays(document.createElement('img'), [box, createTextBox(0, 0, 0, { text: 'x' })], [612, 792], 190, 277)
    expect(wrap.querySelector('.iwae-print-image')).toBeNull()
    expect(wrap.querySelector('.iwae-print-text')).not.toBeNull()
  })
})
