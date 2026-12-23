// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const files = new Map<string, unknown>([['노트/A.iwnote', { version: 1, blocks: [] }]])

vi.mock('../../bridge/memoNotes', () => ({
  memoNoteLock: () => null,
  listMemoNoteTree: vi.fn(async () => ({ entries: [...files.keys()].map((path) => ({ path, title: path.split('/').at(-1)!.replace('.iwnote', '') })), folders: [] })),
  readMemoNote: vi.fn(async (_vault: unknown, path: string) => files.get(path)),
  writeMemoNote: vi.fn(async () => undefined),
  trashMemoNote: vi.fn(async () => undefined),
  renameMemoNote: vi.fn(async () => undefined),
  renameMemoNoteFolder: vi.fn(async () => undefined),
  trashMemoNoteFolder: vi.fn(async () => undefined),
  createMemoNoteFolder: vi.fn(async () => undefined),
  memoNoteCodec: {},
  inspectMemoNote: vi.fn(async () => ({ state: 'same' })),
  adoptMemoNoteText: vi.fn(),
  watchMemoNoteFiles: vi.fn(async () => () => undefined),
  onMemoNotesChanged: vi.fn(async () => () => undefined),
}))

const { useMemoNotes } = await import('./useMemoNotes')
const { undo, redo, clearUndo } = await import('../undoStack')

describe('note undo after rename', () => {
  it('undo and redo still reach the note after it was renamed', async () => {
    clearUndo()
    const vault = { root: 'C:/vault-undo' } as never
    const { result } = renderHook(() => useMemoNotes(vault, [], () => '', () => {}))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    act(() => result.current.updateNoteAt('노트/A.iwnote', (note) => ({ ...note, blocks: [{ id: 't', kind: 'text', text: 'x' }] })))
    await act(async () => { await result.current.rename('노트/A.iwnote', 'B') })
    const blocks = () => result.current.noteAt('노트/B.iwnote')?.blocks.length
    expect(blocks()).toBe(1)
    act(() => { undo() })
    expect(blocks()).toBe(0)
    act(() => { redo() })
    expect(blocks()).toBe(1)
  })
})

describe('옮긴 글 문서의 노트', () => {
  it('노트의 docId 가 새 경로를 따라가고 되돌리기에는 남지 않는다', async () => {
    clearUndo()
    files.set('노트/A.iwnote', { version: 1, blocks: [], docId: 'a.md' })
    const vault = { root: 'C:/vault-owner' } as never
    const { result } = renderHook(() => useMemoNotes(vault, [], () => '', () => {}))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    act(() => result.current.moveOwners(new Map([['a.md', '폴더/a.md']])))
    expect(result.current.noteAt('노트/A.iwnote')?.docId).toBe('폴더/a.md')
    act(() => { undo() })
    expect(result.current.noteAt('노트/A.iwnote')?.docId).toBe('폴더/a.md')
    files.set('노트/A.iwnote', { version: 1, blocks: [] })
  })
})

describe('note undo merging', () => {
  it('잇달아 고친 것은 한 번에 첫 고침 전으로 돌아간다', async () => {
    clearUndo()
    const vault = { root: 'C:/vault-merge' } as never
    const { result } = renderHook(() => useMemoNotes(vault, [], () => '', () => {}))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    const ids = () => result.current.noteAt('노트/A.iwnote')?.blocks.map((block) => block.id)
    for (const id of ['a', 'b', 'c']) {
      await act(async () => { result.current.updateNoteAt('노트/A.iwnote', (note) => ({ ...note, blocks: [...note.blocks, { id, kind: 'text', text: id }] })) })
    }
    act(() => { undo() })
    expect(ids()).toEqual([])
    act(() => { redo() })
    expect(ids()).toEqual(['a', 'b', 'c'])
  })
})
