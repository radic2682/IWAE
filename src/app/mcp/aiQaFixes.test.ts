// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocSource } from '../../core/docSources'
import type { PdfBookmark } from '../../core/pdfBookmarks'
import { clearUndo, undo } from '../undoStack'
import { aiChanges, resetAiChangeLog } from './aiChangeLog'
import { handleMcpOp } from './index'
import { resetHighlightOverlay } from './memoTools'
import { fakeApp, makeEnv } from './testHarness'
import type { McpDeps, McpLibraryDoc } from './types'

vi.mock('../../bridge/pdf', async () => {
  const h = await import('./testPdf')
  return { ...(await vi.importActual<object>('../../bridge/pdf')), pageTextIndex: h.fakePageTextIndex }
})

beforeEach(() => {
  clearUndo()
  resetAiChangeLog()
  resetHighlightOverlay()
})

const PDFS = { d1: ['The regulator shall settle within 5 ms.', 'second page'] }
const doc = (docId: string, extra: Partial<McpLibraryDoc> = {}): McpLibraryDoc => ({ docId, title: `문서 ${docId}`, kind: 'pdf', folder: '', favorite: false, pageCount: 2, lastOpenedAt: null, addedAt: null, pagesWithText: 2, scanned: false, ocr: 'none', ...extra })
const env = (app: Parameters<typeof fakeApp>[0] = {}) => makeEnv({ app: fakeApp({ docs: [doc('d1'), doc('md', { kind: 'markdown', scanned: null, ocr: null })], ...app }), pdfs: PDFS })

function sourceStore(base: McpDeps) {
  let data: Record<string, DocSource[]> = {}
  let counter = 0
  const docSources: NonNullable<McpDeps['docSources']> = {
    all: () => data,
    add: (docId, input) => {
      counter += 1
      data = { ...data, [docId]: [...(data[docId] ?? []), { id: `s${counter}`, label: input.label ?? '', target: input.target, addedAt: 'x' }] }
      return true
    },
    update: (docId, id, patch) => { data = { ...data, [docId]: data[docId]!.map((item) => item.id === id ? { ...item, ...patch } : item) } },
    remove: (docId, id) => { data = { ...data, [docId]: (data[docId] ?? []).filter((item) => item.id !== id) } },
    restore: (docId, source) => { data = { ...data, [docId]: [...(data[docId] ?? []), source] } },
  }
  return { deps: { ...base, docSources }, list: () => data.d1 ?? [] }
}

describe('출처', () => {
  it('source_remove 를 되돌리면 같은 id 로 살아나 앞선 source_update 도 되돌릴 수 있다', async () => {
    const { deps, list } = sourceStore(env().deps)
    await handleMcpOp('source_add', { doc_id: 'd1', sources: [{ target: 'https://example.com/a', label: '처음' }] }, deps)
    await handleMcpOp('source_update', { doc_id: 'd1', id: 's1', label: '고침' }, deps)
    await handleMcpOp('source_remove', { doc_id: 'd1', ids: ['s1'] }, deps)
    await handleMcpOp('ai_undo', {}, deps)
    expect(list()).toMatchObject([{ id: 's1', label: '고침' }])
    expect(await handleMcpOp('ai_undo', { seq: 2 }, deps)).toMatchObject({ undone: [2] })
    expect(list()).toMatchObject([{ id: 's1', label: '처음' }])
  })

  it('없는 문서에는 source_add 를 하지 않는다', async () => {
    const { deps, list } = sourceStore(env().deps)
    await expect(handleMcpOp('source_add', { doc_id: 'nope', sources: [{ target: 'https://example.com' }] }, deps)).rejects.toThrow(/doc_id not found/u)
    expect(list()).toEqual([])
    expect(aiChanges().changes).toEqual([])
  })
})

describe('인자 검사', () => {
  it('ai_undo 는 범위 밖 steps·seq 를 거절하고 글자 숫자는 받는다', async () => {
    const e = env()
    await e.call('note_create', { title: '하나' })
    for (const steps of [0, -1, 51, 1.5, 'x']) await expect(e.call('ai_undo', { steps })).rejects.toThrow(/steps/u)
    await expect(e.call('ai_undo', { seq: 0 })).rejects.toThrow(/seq/u)
    expect(e.notes.size).toBe(1)
    expect(await e.call('ai_undo', { steps: '1' })).toMatchObject({ undone: [1] })
  })

  it('pdf_add_page_numbers 는 음수 start_at 을 거절한다', async () => {
    const runPdfTool = vi.fn()
    await expect(env({ runPdfTool }).call('pdf_add_page_numbers', { doc_id: 'd1', start_at: -5 })).rejects.toThrow(/start_at/u)
    expect(runPdfTool).not.toHaveBeenCalled()
  })

  it('memo_update 의 틀린 rating·color 는 아무것도 바꾸지 않는다', async () => {
    const e = env()
    await e.call('memo_add', { memos: [{ doc_id: 'd1', page: 1, from_text: 'The regulator', note: 'n', rating: 4 }] })
    const id = e.highlights()[0]!.id
    const result = await e.call('memo_update', { updates: [{ id, rating: 9 }, { id, color: 'nocolor', note: 'x' }] }) as { updated: string[]; skipped: { reason: string }[] }
    expect(result.updated).toEqual([])
    expect(result.skipped.map((item) => item.reason.split(':')[0])).toEqual(['rating', 'color'])
    expect(e.highlights()[0]).toMatchObject({ rating: 4, note: 'n' })
    await e.call('memo_update', { updates: [{ id, rating: '2' }] })
    expect(e.highlights()[0]!.rating).toBe(2)
  })

  it('library_set_favorite 는 모르는 id 가 섞이면 하나도 바꾸지 않는다', async () => {
    const setFavorite = vi.fn()
    await expect(env({ setFavorite }).call('library_set_favorite', { doc_ids: ['d1', 'zz'], favorite: true })).rejects.toThrow(/zz/u)
    expect(setFavorite).not.toHaveBeenCalled()
    expect(aiChanges().changes).toEqual([])
  })
})

describe('문서 상태', () => {
  it('Markdown 은 ocr_status 에서 스캔본이 아니다', async () => {
    expect(await env().call('ocr_status', { doc_id: 'md' })).toMatchObject({ scanned: false })
  })

  it('암호를 넣지 않은 PDF 의 doc_info 는 암호 때문이라고 말한다', async () => {
    const e = env()
    const deps = { ...e.deps, loadPdfById: async () => { throw Object.assign(new Error('x'), { name: 'PdfPasswordError' }) } }
    await expect(handleMcpOp('doc_info', { doc_id: 'd1' }, deps)).rejects.toThrow(/암호/u)
    await expect(env().call('doc_info', { doc_id: 'md' })).rejects.toThrow(/PDF만/u)
  })
})

describe('책갈피', () => {
  it('이미 있는 책갈피에는 바꿨다고 하지 않는다(제목 유지 · 변경 목록 없음)', async () => {
    const mine: PdfBookmark = { id: 'd1:0', docId: 'd1', page: 0, title: '내 것', createdAt: 'x' }
    const addBookmark = vi.fn(() => 'd1:0')
    const result = await env({ bookmarks: [mine], addBookmark }).call('bookmark_add', { doc_id: 'd1', page: 1, title: 'AI' })
    expect(result).toMatchObject({ id: 'd1:0', added: false, title: '내 것' })
    expect(addBookmark).not.toHaveBeenCalled()
    expect(aiChanges().changes).toEqual([])
  })
})

describe('노트', () => {
  it('ticket 블록은 ticket_id 를 줘도 title 을 지킨다', async () => {
    const e = env()
    await e.call('memo_add', { memos: [{ doc_id: 'd1', page: 1, from_text: 'The regulator', note: 'n' }] })
    await e.call('note_append', { title: '표', blocks: [{ kind: 'ticket', highlight_id: e.highlights()[0]!.id, ticket_id: 'RR-9', title: 'RR 티켓 제목' }] })
    expect([...e.notes.values()][0]!.blocks[0]).toMatchObject({ ticket: { id: 'RR-9', title: 'RR 티켓 제목' } })
  })

  it('뒤에 AI 가 덧붙인 노트 만들기는 seq 로 되돌리지 않는다', async () => {
    const e = env()
    await e.call('note_create', { title: '정리' })
    await e.call('note_append', { title: '정리', blocks: [{ kind: 'text', text: '더하기' }] })
    expect(await e.call('ai_undo', { seq: 1 })).toMatchObject({ undone: [], skipped: [{ seq: 1, reason: 'edited since' }] })
    expect(e.notes.size).toBe(1)
    expect(await e.call('ai_undo', { steps: 2 })).toMatchObject({ undone: [2, 1] })
  })

  it('밖에서 바뀐 내용을 먼저 읽어 들이고 그 위에 쓴다', async () => {
    const e = env()
    await e.call('note_create', { title: '정리' })
    const path = [...e.notes.keys()][0]!
    const outside = { id: 'out', kind: 'text' as const, text: '밖에서' }
    const deps: McpDeps = { ...e.deps, notes: { ...e.deps.notes!, sync: async () => { e.notes.set(path, { ...e.notes.get(path)!, blocks: [outside] }) }, flush: async () => true } }
    await handleMcpOp('note_append', { title: '정리', blocks: [{ kind: 'text', text: 'AI' }] }, deps)
    expect(e.notes.get(path)!.blocks.map((block) => block.kind === 'text' ? block.text : '')).toEqual(['밖에서', 'AI'])
  })

  it('파일에 쓰지 못하면 성공이라 하지 않고 바꾼 것을 걷는다', async () => {
    const e = env()
    await e.call('note_create', { title: '정리' })
    const deps: McpDeps = { ...e.deps, notes: { ...e.deps.notes!, flush: async () => false } }
    await expect(handleMcpOp('note_append', { title: '정리', blocks: [{ kind: 'text', text: 'AI' }] }, deps)).rejects.toThrow(/changed on disk/u)
    expect([...e.notes.values()][0]!.blocks).toEqual([])
    undo()
  })
})
