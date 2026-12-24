// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PersistentPdfHighlight } from '../../pdf/persistentHighlight'
import { MarkdownWriteLayer } from './MarkdownWriteLayer'

const seen = vi.hoisted(() => ({ erase: undefined as undefined | ((page: number, point: { x: number; y: number }) => void) }))
vi.mock('../../pdf/PdfOverlayLayer', () => ({
  PdfOverlayLayer: (props: { onErasePoint?: (page: number, point: { x: number; y: number }) => void }) => { seen.erase = props.onErasePoint; return null },
}))

afterEach(cleanup)

describe('MarkdownWriteLayer: 지우개', () => {
  it('형광펜 도구로 칠한 자리를 지나가면 지운다', () => {
    const onPaintRemoved = vi.fn()
    render(<MarkdownWriteLayer
      path="a.md" articleRef={{ current: null }} scrollTop={0} scrollHeight={800} zoom={100} mode="edit"
      rectsOf={([start]) => [{ x: start * 10, y: 100, w: 20, h: 16 }]} boxRequest={null} highlights={[]} overlays={[]}
      onOverlayAdd={vi.fn()} onOverlayUpdate={vi.fn()} onOverlayRemove={vi.fn()}
      paintMarks={[{ id: 'p1', selection: { startOffset: 10, endOffset: 12 } }, { id: 'p2', selection: { startOffset: 40, endOffset: 42 } }]}
      onPaintRemoved={onPaintRemoved}
    />)
    seen.erase!(0, { x: 105, y: 108 })
    expect(onPaintRemoved.mock.calls).toEqual([['p1']])
  })
})

describe('MarkdownWriteLayer: 쓰는 중인 영역 메모', () => {
  it('네모만 그리고 안의 글은 칠하지 않는다', () => {
    const draft = { id: 'r1', kind: 'region', color: 'yellow', note: '', anchor: { docId: 'a.md', page: 0, quote: '표', charRange: [10, 12], rects: [{ x: 5, y: 40, w: 100, h: 60 }] } } as unknown as PersistentPdfHighlight
    const { container } = render(<MarkdownWriteLayer
      path="a.md" articleRef={{ current: null }} scrollTop={0} scrollHeight={800} zoom={100} mode="edit"
      rectsOf={([start]) => [{ x: start * 10, y: 100, w: 20, h: 16 }]} boxRequest={null} highlights={[]} overlays={[]}
      onOverlayAdd={vi.fn()} onOverlayUpdate={vi.fn()} onOverlayRemove={vi.fn()} draftMemo={draft}
    />)
    expect(container.querySelectorAll('.markdown-mark-region')).toHaveLength(1)
    expect(container.querySelectorAll('.markdown-mark')).toHaveLength(0)
  })
})
