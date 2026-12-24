// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { MemoNote } from '../../core/memoNote'
import { EMPTY_MEMO_NOTE } from '../../core/memoNote'
import type { ZoteroImportDeps } from './zoteroImportActions'
import { useInteropActions } from './useInteropActions'

const seen = vi.hoisted(() => ({ run: undefined as undefined | ((deps: ZoteroImportDeps) => void) }))
vi.mock('./zoteroImportActions', () => ({
  importZoteroLibrary: vi.fn(async (_path: string, deps: ZoteroImportDeps) => { seen.run?.(deps); return {} }),
  zoteroReportLine: () => '',
}))

it('한 문서에 잇달아 붙이면 방금 만든 노트에 이어 붙인다', async () => {
  const notes = new Map<string, MemoNote>()
  seen.run = (deps) => {
    deps.addToDocNote('d1', ['h1'], [])
    deps.addToDocNote('d1', [], ['Zotero 노트: 둘째'])
  }
  const memoNotes = {
    listNotes: () => [...notes].map(([title, note]) => ({ path: title, title, blocks: note.blocks.length, ...(note.docId === undefined ? {} : { docId: note.docId }) })),
    editNoteTitled: (title: string, change: (note: MemoNote) => MemoNote) => { notes.set(title, change(notes.get(title) ?? EMPTY_MEMO_NOTE)); return title },
  }
  const deps = {
    vault: { root: 'C:/V' }, highlights: [], addManyHighlights: () => 0, memoNotes, docOwner: () => null, docLabel: () => 'PDF',
    bibliography: { entries: {}, saveEntry: vi.fn() }, activePdfDocId: null, activePdfPages: 0, showNote: vi.fn(),
  } as unknown as Parameters<typeof useInteropActions>[0]
  const { result } = renderHook(() => useInteropActions(deps))
  await act(async () => { await result.current.runZotero('C:/Zotero') })
  expect([...notes.values()].map((note) => note.blocks.length)).toEqual([2])
})
