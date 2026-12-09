import { describe, expect, it } from 'vitest'
import { buildFlattenOp, chapterRanges, compactPageList, countMarks, parsePageRanges, safeFileStem, toolCopyStem } from './pdfToolOps'
import type { PersistentPdfHighlight } from '../pdf/persistentHighlight'
import type { PdfOverlay } from './pdfOverlays'
import { pdfImageAbsolutePath } from '../bridge/pdfImages'

const anchor = (page: number, docId = 'doc') => ({ docId, page, rects: [{ x: 10, y: 20, w: 30, h: 12 }], quote: 'q', charStart: 0, charEnd: 1 })
const highlights = [
  { id: 'h1', anchor: anchor(0), color: 'green', note: ' memo ' },
  { id: 'h2', anchor: anchor(1), color: 'yellow', kind: 'region', note: 'figure note' },
  { id: 'h3', anchor: anchor(2), color: 'pink', box: { x: 100, y: 120, w: 80 }, note: 'box memo' },
  { id: 'other', anchor: anchor(0, 'other'), color: 'blue' },
] as unknown as PersistentPdfHighlight[]
const overlays: PdfOverlay[] = [
  { id: 'o1', kind: 'text', page: 0, x: 1, y: 2, w: 100, text: 'hello', size: 10, color: '#111111' },
  { id: 'o2', kind: 'text', page: 0, x: 1, y: 2, w: 100, text: '   ', size: 10, color: '#111111' },
  { id: 'o3', kind: 'shape', shape: 'redact', page: 1, x: 5, y: 6, w: 7, h: 8, color: '#000000', width: 1 },
  { id: 'o4', kind: 'line', page: 1, x1: 0, y1: 0, x2: 9, y2: 9, color: '#d9363e', width: 2, arrow: true },
]

describe('buildFlattenOp', () => {
  it('글자 형광펜은 주석, 영역·박스 메모는 쪽지, 덮개는 그림, 가리기는 가릴 곳으로 나눈다', () => {
    const op = buildFlattenOp('doc', highlights, overlays, { highlights: true, overlays: true, notes: true, redactions: true })
    expect(op.highlights).toEqual([{ page: 0, rects: [{ x: 10, y: 20, w: 30, h: 12 }], color: [110, 200, 120], note: 'memo' }])
    expect(op.notes).toEqual([
      { page: 1, rect: { x: 10, y: 20, w: 30, h: 12 }, text: 'figure note' },
      { page: 2, rect: { x: 100, y: 120, w: 80, h: 40 }, text: 'box memo' },
    ])
    expect(op.overlays.map((overlay) => overlay.kind)).toEqual(['text', 'line'])
    expect(op.redactions).toEqual([{ page: 1, rect: { x: 5, y: 6, w: 7, h: 8 } }])
  })

  it('고르지 않은 것은 넣지 않는다', () => {
    const op = buildFlattenOp('doc', highlights, overlays, { highlights: false, overlays: false, notes: false, redactions: true })
    expect([op.highlights.length, op.notes.length, op.overlays.length, op.redactions.length]).toEqual([0, 0, 0, 1])
  })

  it('종류별로 센다', () => {
    expect(countMarks('doc', highlights, overlays)).toEqual({ highlights: 1, notes: 2, overlays: 3, redactions: 1 })
  })
})

describe('parsePageRanges', () => {
  it('범위·낱쪽·끝까지를 읽고 겹치면 한 번만', () => {
    expect(parsePageRanges('1-3, 5, 2, 9-', 10)).toEqual([0, 1, 2, 4, 8, 9])
    expect(parsePageRanges('4-2', 10)).toEqual([3, 2, 1])
  })

  it('못 읽거나 쪽을 넘으면 null', () => {
    expect(parsePageRanges('', 10)).toBeNull()
    expect(parsePageRanges('a-b', 10)).toBeNull()
    expect(parsePageRanges('11', 10)).toBeNull()
  })
})

describe('chapterRanges', () => {
  it('맨 위 단계 목차로 나누고 첫 장 앞은 앞부분', () => {
    const outline = [
      { title: '1 Intro', page: 2, depth: 0 },
      { title: '1.1 Scope', page: 3, depth: 1 },
      { title: '2 Design', page: 5, depth: 0 },
    ]
    expect(chapterRanges(outline, 9)).toEqual([
      { title: '앞부분', from: 0, to: 1 },
      { title: '1 Intro', from: 2, to: 4 },
      { title: '2 Design', from: 5, to: 8 },
    ])
    expect(chapterRanges([], 9)).toEqual([])
  })
})

describe('safeFileStem', () => {
  it('파일 이름에 못 쓰는 글자를 뺀다', () => {
    expect(safeFileStem('a/b:c*?"<>|d')).toBe('abcd')
    expect(safeFileStem('   ')).toBe('PDF')
  })
})

describe('파일 이름 만들기', () => {
  it('제어 문자·끝의 점·예약 이름을 없애고 길이를 줄인다', () => {
    expect(safeFileStem('1 장\tA\r\nB.. ')).toBe('1 장 A B')
    expect(safeFileStem('CON')).toBe('_CON')
    expect(safeFileStem('nul.txt')).toBe('_nul.txt')
    expect(safeFileStem('가'.repeat(200)).length).toBeLessThanOrEqual(33)
    const emoji = safeFileStem('😀'.repeat(100), 60)
    expect(new TextEncoder().encode(emoji).length).toBeLessThanOrEqual(100)
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/u)
  })

  it('쪽 범위를 짧게 줄인다', () => {
    expect(compactPageList(Array.from({ length: 100 }, (_, i) => i))).toBe('1-100')
    expect(compactPageList([0, 1, 2, 6, 8, 9])).toBe('1-3,7,9-10')
  })

  it('제목과 덧붙임이 아무리 길어도 이름이 255바이트를 넘지 않는다', () => {
    const stem = toolCopyStem('긴제목'.repeat(100), `(p.${compactPageList([...Array(50).keys()].map((i) => i * 2))})`)
    expect(new TextEncoder().encode(`${stem} (99).pdf`).length).toBeLessThanOrEqual(255)
    expect(toolCopyStem('Paper', '')).toBe('Paper')
  })
})

describe('그림 상자 굽기', () => {
  const image: PdfOverlay = { id: 'img', kind: 'image', page: 2, x: 10, y: 20, w: 200, h: 100, src: `.iwae/pdf-images/${'c'.repeat(64)}.png` }
  const withImage = [...overlays, image]
  const resolver = (src: string) => `C:/Vault/${src}`

  it('그림 상자는 덮개로 세고 굽는 목록에 절대 경로와 함께 들어간다', () => {
    expect(countMarks('doc', highlights, withImage)).toEqual({ highlights: 1, notes: 2, overlays: 4, redactions: 1 })
    const op = buildFlattenOp('doc', highlights, withImage, { highlights: false, overlays: true, notes: false, redactions: false }, undefined, resolver)
    expect(op.overlays.at(-1)).toEqual({ kind: 'image', page: 2, x: 10, y: 20, w: 200, h: 100, path: `C:/Vault/${image.kind === 'image' ? image.src : ''}` })
  })

  it('Vault 를 모르거나 안전하지 않은 경로면 굽지 않는다(나머지는 그대로)', () => {
    const without = buildFlattenOp('doc', highlights, withImage, { highlights: false, overlays: true, notes: false, redactions: false })
    expect(without.overlays.map((overlay) => overlay.kind)).toEqual(['text', 'line'])
    const refused = buildFlattenOp('doc', highlights, withImage, { highlights: false, overlays: true, notes: false, redactions: false }, undefined, () => null)
    expect(refused.overlays.map((overlay) => overlay.kind)).toEqual(['text', 'line'])
  })

  it('실제 경로 풀이는 안전한 Vault 기준 경로만 절대 경로로 바꾼다', () => {
    expect(pdfImageAbsolutePath('C:\\Vault\\', '.iwae/pdf-images/a.png')).toBe('C:\\Vault/.iwae/pdf-images/a.png')
    expect(pdfImageAbsolutePath('C:/Vault', '.iwae/pdf-images/../a.png')).toBeNull()
    expect(pdfImageAbsolutePath('C:/Vault', 'notes/a.png')).toBeNull()
  })
})

describe('buildFlattenOp: 여백 필기는 쪽 밖을 자른다', () => {
  it('쪽 밖으로 반쯤 나간 펜 획은 쪽 경계에서 잘려 구워지고, 여백에만 있는 것은 빠진다', async () => {
    const { createInk } = await import('./pdfOverlays')
    const half = createInk(0, [[50, 50], [80, 50], [120, 50], [160, 50]])
    const outside = createInk(0, [[-60, 10], [-20, 40]])
    const op = buildFlattenOp('d', [], [half, outside], { highlights: false, notes: false, overlays: true, redactions: false }, undefined, undefined, [[100, 100]])
    expect(op.overlays).toHaveLength(1)
    const flat = op.overlays[0]!
    expect(flat.kind).toBe('ink')
    if (flat.kind === 'ink') {
      expect(flat.points[0]).toEqual([50, 50])
      expect(flat.points[flat.points.length - 1]).toEqual([100, 50])
    }
  })
})
