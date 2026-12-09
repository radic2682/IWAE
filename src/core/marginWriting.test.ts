import { describe, expect, it } from 'vitest'
import { clipOverlayToPage, clipOverlaysToPages, clipSegmentToBox, MARGIN_FRACTION, pageWidthInRow } from './marginWriting'
import { createInk, createLine, createShape, createTextBox, parsePdfOverlays, type PdfInk, type PdfLine } from './pdfOverlays'

describe('pageWidthInRow', () => {
  it('여백이 없으면 한 줄을 쪽 수로 나눈다', () => {
    expect(pageWidthInRow(600, 6, 2, 0)).toBe(297)
    expect(pageWidthInRow(600, 6, 1, 0)).toBe(600)
  })
  it('한 장 보기: 여백 50% 씩이면 쪽은 줄의 절반이다', () => {
    expect(pageWidthInRow(600, 6, 1, MARGIN_FRACTION)).toBe(300)
  })
  it('두 장 보기: 바깥 두 쪽에만 여백을 둔다', () => {
    expect(pageWidthInRow(606, 6, 2, 0.5)).toBe(200)
  })
})

describe('clipSegmentToBox', () => {
  it('쪽을 가로지르는 선은 양 끝이 잘린다', () => {
    const clipped = clipSegmentToBox([-50, 50], [150, 50], 100, 100)!
    expect(clipped.a).toEqual([0, 50])
    expect(clipped.b).toEqual([100, 50])
    expect(clipped.startMoved && clipped.endMoved).toBe(true)
  })
  it('쪽에 닿지 않으면 null', () => {
    expect(clipSegmentToBox([-50, 10], [-10, 90], 100, 100)).toBeNull()
  })
})

describe('clipOverlayToPage', () => {
  it('쪽 밖으로 반쯤 나간 펜 획은 옮기지도 버리지도 않고 쪽 경계에서 자른다', () => {
    const ink = createInk(0, [[50, 50], [80, 50], [120, 50], [160, 50]], { width: 2 })
    const [kept] = clipOverlayToPage(ink, [100, 100]) as PdfInk[]
    expect(kept!.points[0]).toEqual([50, 50])
    expect(kept!.points[kept!.points.length - 1]).toEqual([100, 50])
    // 좌표는 하나도 옮겨지지 않았다
    expect(kept!.points.every(([x]) => x >= 50 && x <= 100)).toBe(true)
  })
  it('쪽 밖으로 나갔다 들어온 획은 두 조각이 된다', () => {
    const ink = createInk(0, [[10, 10], [10, 90], [-30, 90], [-30, 10], [10, 10]])
    const pieces = clipOverlayToPage(ink, [100, 100])
    expect(pieces.length).toBeGreaterThanOrEqual(1)
    for (const piece of pieces as PdfInk[]) for (const [x, y] of piece.points) { expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(100) }
  })
  it('여백에만 있는 획은 뺀다', () => {
    expect(clipOverlayToPage(createInk(0, [[-40, 10], [-20, 40]]), [100, 100])).toEqual([])
  })
  it('선: 잘린 끝의 화살촉은 뗀다', () => {
    const line = createLine(0, { x: 50, y: 50 }, { x: 160, y: 50 }, { arrow: true })
    const [kept] = clipOverlayToPage(line, [100, 100]) as PdfLine[]
    expect(kept!.x1).toBe(50)
    expect(kept!.x2).toBe(100)
    expect(kept!.arrow).toBeUndefined()
  })
  it('쪽에 걸친 글 상자는 그대로, 여백에만 있는 것은 뺀다', () => {
    expect(clipOverlayToPage(createTextBox(0, 80, 10, { w: 100, text: 'a' }), [100, 100])).toHaveLength(1)
    expect(clipOverlayToPage(createTextBox(0, -150, 10, { w: 100, text: 'a' }), [100, 100])).toHaveLength(0)
    expect(clipOverlayToPage(createTextBox(0, 120, 10, { w: 100, text: 'a' }), [100, 100])).toHaveLength(0)
  })
  it('도형', () => {
    expect(clipOverlayToPage(createShape(0, 'rect', { x: 90, y: 10 }, { x: 140, y: 50 }), [100, 100])).toHaveLength(1)
    expect(clipOverlayToPage(createShape(0, 'rect', { x: 110, y: 10 }, { x: 140, y: 50 }), [100, 100])).toHaveLength(0)
  })
  it('쪽 크기를 모르는 쪽은 그대로 둔다', () => {
    const ink = createInk(3, [[-5, 5], [200, 5]])
    expect(clipOverlaysToPages([ink], [[100, 100]])).toEqual([ink])
  })
})

describe('여백 좌표 읽기', () => {
  it('쪽 밖 좌표는 버리지 않고 안전한 범위 안에서 남긴다', () => {
    const file = parsePdfOverlays({ overlays: { d: [
      { id: 'a', kind: 'line', page: 0, x1: -300, y1: 5, x2: 900, y2: 5, color: '#111111', width: 2 },
      { id: 'b', kind: 'text', page: 0, x: -200, y: 3, w: 100, text: 'hi', size: 10, color: '#111111' },
      { id: 'c', kind: 'ink', page: 0, points: [[-10, 1], [1e9, 2]], color: '#111111', width: 2 },
    ] } })
    const list = file.overlays.d!
    expect(list).toHaveLength(3)
    expect((list[0] as PdfLine).x1).toBe(-300)
    expect((list[1] as { x: number }).x).toBe(-200)
    expect((list[2] as PdfInk).points[1]![0]).toBe(20000)
  })
})
