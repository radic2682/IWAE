// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePdfHighlights, type PdfHighlightStorage } from '../app/documents/usePdfHighlights'
import { clearUndo, undo } from '../app/undoStack'
import type { PersistentPdfHighlight } from './persistentHighlight'
import { PdfPane } from './PdfPane'

const seen = vi.hoisted(() => ({ erase: undefined as undefined | ((page: number, point: { x: number; y: number }, erased: Set<string>) => void) }))
vi.mock('./PdfOverlayLayer', async (importOriginal) => ({
  ...await importOriginal<typeof import('./PdfOverlayLayer')>(),
  PdfOverlayLayer: (props: { onErasePoint?: typeof seen.erase }) => { seen.erase = props.onErasePoint; return null },
}))

afterEach(() => { cleanup(); clearUndo() })

const mine = '0123456789ab'
// 두 문서의 같은 쪽·같은 자리에 형광펜과 영역 메모가 하나씩
const mark = (id: string, docId: string, y: number, kind?: 'region') => ({ id, color: 'yellow', note: '', ...(kind === undefined ? {} : { kind }), anchor: { docId, page: 0, coordSpace: 'pdfium-page', rects: [{ x: 10, y, w: 100, h: 20 }], charRange: [0, 1], quote: 'A', prefix: '', suffix: '' } }) as PersistentPdfHighlight
const marks = [mark('mine-text', mine, 10), mark('mine-region', mine, 100, 'region'), mark('other-text', 'bbbbbbbbbbbb', 10), mark('other-region', 'bbbbbbbbbbbb', 100, 'region')]

describe('PdfPane: 지우개', () => {
  it('지우는 문서의 형광펜·영역 메모만 지우고 다른 문서 것은 두며, 되돌리면 지운 것이 돌아온다', async () => {
    const storage: PdfHighlightStorage = { load: vi.fn().mockResolvedValue(marks), save: vi.fn().mockResolvedValue(undefined) }
    let ids: string[] = []
    function Host() {
      const list = usePdfHighlights(storage)
      ids = list.highlights.map((item) => item.id).sort()
      return <PdfPane docId={mine} pageSizes={[[612, 792]]} hasText={false} interactionMode="edit"
        persistentHighlights={list.highlights} onPersistentHighlightRemoved={list.remove}
        onOverlayAdd={vi.fn()} onOverlayUpdate={vi.fn()} onOverlayRemove={vi.fn()} />
    }
    render(<Host />)
    await waitFor(() => expect(ids).toHaveLength(4))

    act(() => { seen.erase!(0, { x: 20, y: 15 }, new Set()) })
    act(() => { seen.erase!(0, { x: 20, y: 105 }, new Set()) })
    expect(ids).toEqual(['other-region', 'other-text'])

    act(() => { undo(); undo() })
    expect(ids).toEqual(['mine-region', 'mine-text', 'other-region', 'other-text'])
  })
})
