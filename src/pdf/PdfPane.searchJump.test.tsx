// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PdfSearchMatch } from '../core/pdfSearch'
import { PdfPane } from './PdfPane'

vi.mock('../bridge/pdf', async () => ({
  ...(await vi.importActual<typeof import('../bridge/pdf')>('../bridge/pdf')),
  pageTextIndex: vi.fn(async () => ({ text: '', chars: [] })),
  pageLinks: vi.fn(async () => []),
}))

const DOC = '0123456789ab'
const sizes = Array.from({ length: 6 }, () => [595, 842] as const)
const match = (page: number): PdfSearchMatch => ({ id: `m${page}`, docId: DOC, page, start: 0, end: 1, quote: 'A', before: '', after: '', rects: [{ x: 30, y: 10, w: 10, h: 10 }] })

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
})

describe('검색 결과로 가기', () => {
  it('searchAutoJump 가 꺼져 있으면 옮기지 않고, 사람이 다음 결과를 고르면 옮긴다', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const matches = [match(3), match(5)]
    const pane = (active: string, auto: boolean, nonce: number) => <PdfPane docId={DOC} pageSizes={sizes} hasText searchMatches={matches} activeSearchMatchId={active} searchAutoJump={auto} searchJumpNonce={nonce} />
    const view = render(pane('m3', false, 0))
    const scroller = view.container.querySelector('.pdf-pane') as HTMLElement
    await waitFor(() => expect(view.container.querySelector('img.pdf-page-full')).not.toBeNull())
    expect(scroller.scrollTop).toBe(0)
    view.rerender(pane('m5', true, 1))
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0))
  })
})
