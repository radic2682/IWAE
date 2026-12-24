// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocSource } from '../../core/docSources'
import type { PdfBookmark } from '../../core/pdfBookmarks'
import { useMcpMemoBridge } from '../notes/useMcpMemoBridge'
import { clearUndo, redo, undo } from '../undoStack'
import { aiChanges, aiSessionId, resetAiChangeLog } from './aiChangeLog'
import { resetHighlightOverlay } from './memoTools'
import { fakeApp, makeEnv } from './testHarness'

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
const docs = [{ docId: 'd1', title: '전원 사양서' }] as never
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('AI 변경 되돌리기', () => {
  it('이미 있던 책갈피에 bookmark_add 한 것을 되돌려도 지우지 않는다', async () => {
    const mine: PdfBookmark = { id: 'd1:1', docId: 'd1', page: 1, title: '내 것', createdAt: 'x' }
    const removeBookmark = vi.fn()
    const updateBookmark = vi.fn((id: string) => id)
    const app = fakeApp({ bookmarks: [mine], addBookmark: () => 'd1:1', removeBookmark, updateBookmark })
    const env = makeEnv({ app, pdfs: PDFS })
    await env.call('bookmark_add', { doc_id: 'd1', page: 2, title: 'AI' })
    undo()
    expect(removeBookmark).not.toHaveBeenCalled()
    await env.call('bookmark_add', { doc_id: 'd1', page: 2, title: 'AI', emoji: '⭐' })
    undo()
    expect(removeBookmark).not.toHaveBeenCalled()
    expect(updateBookmark).toHaveBeenLastCalledWith('d1:1', { emoji: '' })
  })

  it('source_add 는 목록이 늦게 갱신돼도 기록에 남고 되돌릴 수 있다', async () => {
    let live: Record<string, DocSource[]> = {}
    let shown = live
    const env = makeEnv({ app: fakeApp({ docs }), pdfs: PDFS })
    const deps = env.deps as { docSources?: unknown }
    deps.docSources = {
      all: () => shown,
      add: (docId: string, input: { target: string }) => {
        live = { ...live, [docId]: [...(live[docId] ?? []), { id: 's1', label: '', target: input.target, addedAt: 'x' }] }
        return true
      },
      update: () => undefined,
      restore: () => undefined,
      remove: (docId: string, id: string) => { live = { ...live, [docId]: live[docId]!.filter((item) => item.id !== id) } },
    }
    await env.call('source_add', { doc_id: 'd1', sources: [{ target: 'https://example.com/a' }] })
    shown = live
    expect(aiChanges().changes).toMatchObject([{ tool: 'source_add', target: '전원 사양서' }])
    undo()
    expect(live.d1).toEqual([])
  })

  it('AI 가 뒤에 더 고친 것은 「사람이 고침」이 아니다', async () => {
    const env = makeEnv({ pdfs: PDFS })
    await env.call('note_create', { title: '정리' })
    await env.call('note_append', { title: '정리', blocks: [{ kind: 'text', text: '더하기' }] })
    expect(aiChanges().changes.map((change) => change.edited_since)).toEqual([false, false])
  })

  it('만든 노트를 되돌렸다가 다시 하면 내용까지 돌아온다', async () => {
    const env = makeEnv({ pdfs: PDFS })
    await env.call('note_build', { title: '새로', steps: [{ kind: 'text', text: '본문' }] })
    const before = [...env.notes.values()][0]!.blocks
    expect(before.length).toBeGreaterThan(0)
    undo()
    await settle()
    expect(env.notes.size).toBe(0)
    redo()
    await settle()
    expect([...env.notes.values()][0]!.blocks).toEqual(before)
  })

  it('Vault 를 바꾸면 AI 변경 목록을 비운다', () => {
    const env = makeEnv({ app: fakeApp({ vaultRoot: 'C:/a' }) })
    const { rerender } = renderHook(({ root }) => useMcpMemoBridge({ ...env.deps, app: fakeApp({ vaultRoot: root }) }), { initialProps: { root: 'C:/a' } })
    const first = aiSessionId()
    rerender({ root: 'C:/a' })
    expect(aiSessionId()).toBe(first)
    rerender({ root: 'C:/b' })
    expect(aiSessionId()).not.toBe(first)
  })
})

describe('memo_add', () => {
  it('이미 메모가 있는 형광펜의 메모·색은 그대로 둔다', async () => {
    const env = makeEnv({ app: fakeApp({ docs }), pdfs: PDFS })
    await env.call('memo_add', { memos: [{ doc_id: 'd1', page: 1, from_text: 'The regulator', note: '내 메모' }] })
    const first = env.highlights()[0]!
    const result = await env.call('memo_add', { memos: [{ doc_id: 'd1', page: 1, from_text: 'The regulator', note: 'AI 메모' }] }) as { created: { warnings?: string[] }[] }
    expect(env.highlights()).toHaveLength(1)
    expect(env.highlights()[0]).toMatchObject({ note: '내 메모', color: first.color })
    expect(result.created[0]!.warnings?.join()).toContain('already has a memo')
  })

  it('대상 이름은 문서 id 가 아니라 제목이다', async () => {
    const env = makeEnv({ app: fakeApp({ docs }), pdfs: PDFS })
    await env.call('memo_add', { memos: [{ doc_id: 'd1', page: 1, from_text: 'The regulator', note: 'n' }] })
    expect(aiChanges().changes[0]!.target).toBe('전원 사양서')
  })
})
