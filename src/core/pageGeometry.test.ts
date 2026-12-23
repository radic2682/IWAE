import { shiftPageRatio } from './pdfPageEdit'
import { describe, expect, it } from 'vitest'
import { pageMoves, remapHighlight, shiftDocumentReferences, shiftHighlight, initialPageItems, rotateItem } from './pdfPageEdit'
import { createImageBox, createInk, createLine, createShape, createTextBox, remapOverlayPages, shiftOverlays, type PdfOverlay } from './pdfOverlays'
import { isPdfExcerptSelection } from './pdfExcerpt'
import type { Anchor } from './anchor'

const size = [600, 800] as const
const all: Record<string, readonly PdfOverlay[]> = {
  doc: [
    createInk(0, [[10, 20], [30, 40]]),
    createLine(0, { x: 10, y: 20 }, { x: 110, y: 50 }),
    createShape(0, 'redact', { x: 10, y: 20 }, { x: 110, y: 50 }),
    createImageBox(0, 10, 20, 100, 30, '.iwae/pdf-images/a.png'),
    createTextBox(0, 10, 20, { text: '긴 글\n둘째 줄', w: 100, size: 10 }),
  ],
}
const anchor: Anchor = { docId: 'doc', page: 0, coordSpace: 'pdfium-page', rects: [{ x: 100, y: 200, w: 50, h: 10 }], charRange: [0, 1], quote: 'a', prefix: '', suffix: '' }

describe('쪽 돌리기와 덮개', () => {
  const rotate = { to: 0, rotate: 90 } as const
  it('90도면 점은 따라 돌고 도형은 폭·높이가 바뀌며 그림·글 상자는 크기를 지킨 채 가운데를 옮긴다', () => {
    const [ink, line, shape, image, text] = remapOverlayPages(all, 'doc', new Map([[0, rotate]]), [size]).doc as any[]
    expect(ink.points).toEqual([[780, 10], [760, 30]])
    expect([line.x1, line.y1, line.x2, line.y2]).toEqual([780, 10, 750, 110])
    expect([shape.x, shape.y, shape.w, shape.h]).toEqual([750, 10, 30, 100])
    expect([image.w, image.h]).toEqual([100, 30])
    expect([image.x + 50, image.y + 15]).toEqual([765, 60])
    expect(text.w).toBe(100)
  })

  it('네 번 90도 돌리면 원래 자리다', () => {
    let current = all
    let currentSize: readonly [number, number] = size
    for (let i = 0; i < 4; i += 1) {
      current = remapOverlayPages(current, 'doc', new Map([[0, rotate]]), [currentSize]) as typeof all
      currentSize = [currentSize[1], currentSize[0]]
    }
    current.doc!.forEach((item, index) => {
      const original = all.doc![index]! as unknown as Record<string, unknown>
      for (const [key, value] of Object.entries(item)) {
        if (typeof value === 'number') expect(value).toBeCloseTo(original[key] as number, 6)
        else expect(value).toEqual(original[key])
      }
    })
  })

  it('박스 메모와 영역 메모의 쪽 크기도 돌린다', () => {
    const highlight = { id: 'h', anchor, box: { x: 10, y: 20, w: 100, h: 40 }, pageSize: size }
    const moves = pageMoves([rotateItem(initialPageItems(1)[0]!, 90)])
    let current = remapHighlight(highlight, moves, [size])!
    expect(current.box).toEqual({ x: 710, y: 40, w: 100, h: 40 })
    expect(current.pageSize).toEqual([800, 600])
    for (let i = 1; i < 4; i += 1) current = remapHighlight(current, moves, [current.pageSize!])!
    expect(current).toEqual(highlight)
  })
})

describe('여백 자르기 뒤 옮기기', () => {
  const crop = { left: 20, top: 30, right: 10, bottom: 10 }

  it('덮개와 형광펜을 왼쪽·위 여백만큼 당긴다(음수 여백은 0)', () => {
    const [ink, line, shape] = shiftOverlays(all, 'doc', 20, 30).doc as any[]
    expect(ink.points[0]).toEqual([-10, -10])
    expect([line.x1, line.y2]).toEqual([-10, 20])
    expect([shape.x, shape.y, shape.w]).toEqual([-10, -10, 100])
    const moved = shiftHighlight({ id: 'h', anchor, box: { x: 30, y: 40, w: 100 }, pageSize: size }, { ...crop, right: -5 })
    expect(moved.anchor.rects[0]).toEqual({ x: 80, y: 170, w: 50, h: 10 })
    expect(moved.box).toEqual({ x: 10, y: 10, w: 100 })
    expect(moved.pageSize).toEqual([580, 760])
  })

  it('노트의 발췌 출처를 옮기고 발췌는 새 쪽 안에 남는다', () => {
    const selection = { mode: 'region', anchor, pageSize: size, crop: { x: 0, y: 0, w: 600, h: 800 }, glyphs: [{ c: 'a', x: 100, y: 200, w: 5, h: 10 }] }
    const note = {
      nodes: [{ data: { block: { kind: 'pdfExcerpt', excerpt: { selection, iwae: { anchor } }, highlights: [{ id: 'x', color: 'yellow', rects: [{ x: 100, y: 200, w: 5, h: 10 }] }], source: { anchor } } } }],
      other: { docId: 'else', page: 0, rects: [{ x: 100, y: 200, w: 1, h: 1 }] },
    }
    const next = shiftDocumentReferences(note, 'doc', crop) as typeof note
    const block = next.nodes[0]!.data.block
    expect(isPdfExcerptSelection(block.excerpt.selection)).toBe(true)
    expect(block.excerpt.selection.crop).toEqual({ x: 0, y: 0, w: 570, h: 760 })
    expect(block.excerpt.selection.pageSize).toEqual([570, 760])
    expect(block.excerpt.selection.glyphs[0]).toMatchObject({ x: 80, y: 170 })
    expect(block.excerpt.selection.anchor.rects[0]).toMatchObject({ x: 80, y: 170 })
    expect(block.source.anchor.rects[0]).toMatchObject({ x: 80, y: 170 })
    expect(block.highlights[0]!.rects[0]).toMatchObject({ x: 80, y: 170 })
    expect(next.other).toEqual(note.other)
    expect(shiftDocumentReferences(note, 'none', crop)).toBeNull()
    expect(shiftDocumentReferences(note, 'doc', { left: 0, top: 0, right: 0, bottom: 0 })).toBeNull()
  })
})

describe('여백 자르기와 책갈피', () => {
  it('책갈피는 같은 글 높이에 남고 쪽 밖으로 나가지 않는다', () => {
    // 800pt 쪽에서 400pt 자리 → 위 100, 아래 100 을 자르면 600pt 쪽의 300pt 자리
    expect(shiftPageRatio(0.5, [600, 800], { left: 0, top: 100, right: 0, bottom: 100 })).toBeCloseTo(0.5)
    expect(shiftPageRatio(0.5, [600, 800], { left: 0, top: 200, right: 0, bottom: 0 })).toBeCloseTo(200 / 600)
    expect(shiftPageRatio(0.05, [600, 800], { left: 0, top: 100, right: 0, bottom: 0 })).toBe(0)
  })
})
