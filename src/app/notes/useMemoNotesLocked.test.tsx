// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const LOCKED = '노트/새버전.iwnote'
const writeMemoNote = vi.fn(async () => { throw new Error('newer') })

vi.mock('../../bridge/memoNotes', () => ({
  listMemoNoteTree: vi.fn(async () => ({ entries: [{ path: LOCKED, title: '새버전' }], folders: [] })),
  readMemoNote: vi.fn(async () => ({ version: 1, blocks: [{ id: 'm', kind: 'memo', highlightId: 'h1' }] })),
  memoNoteLock: (_vault: unknown, path: string) => (path === LOCKED ? 'newer' : null),
  writeMemoNote,
  memoNoteCodec: {},
  watchMemoNoteFiles: vi.fn(async () => () => undefined),
  onMemoNotesChanged: vi.fn(async () => () => undefined),
}))

const { useMemoNotes } = await import('./useMemoNotes')
const { flushCanvasSaves } = await import('./useCanvasAutosave')

describe('고칠 수 없는 노트', () => {
  it('형광펜을 지우거나 고치려 해도 그대로 두고, 닫기를 막지 않는다', async () => {
    const vault = { root: 'C:/vault-locked' } as never
    const { result } = renderHook(() => useMemoNotes(vault, [], () => '', () => undefined))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    act(() => { result.current.forgetHighlight('h1') })
    act(() => { result.current.updateNoteAt(LOCKED, (note) => ({ ...note, blocks: [] })) })
    act(() => { result.current.moveOwners(new Map()) })
    expect(result.current.noteAt(LOCKED)!.blocks).toHaveLength(1)
    expect(() => result.current.editNoteTitled('새버전', (note) => ({ ...note, blocks: [] }), false)).toThrow()
    await act(async () => { await flushCanvasSaves() })
    expect(writeMemoNote).not.toHaveBeenCalled()
  })
})
