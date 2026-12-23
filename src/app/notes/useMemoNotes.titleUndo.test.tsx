// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const files = new Map<string, unknown>([['노트/A.iwnote', { version: 1, blocks: [] }]])

vi.mock('../../bridge/memoNotes', () => ({
  memoNoteLock: () => null,
  listMemoNoteTree: vi.fn(async () => ({ entries: [...files.keys()].map((path) => ({ path, title: path.split('/').at(-1)!.replace('.iwnote', '') })), folders: [] })),
  readMemoNote: vi.fn(async (_vault: unknown, path: string) => files.get(path)),
  writeMemoNote: vi.fn(async () => undefined),
  memoNoteCodec: {},
  inspectMemoNote: vi.fn(async () => ({ state: 'same' })),
  adoptMemoNoteText: vi.fn(),
  watchMemoNoteFiles: vi.fn(async () => () => undefined),
  onMemoNotesChanged: vi.fn(async () => () => undefined),
}))

const { useMemoNotes } = await import('./useMemoNotes')
const { undo, clearUndo } = await import('../undoStack')

async function mounted() {
  clearUndo()
  const vault = { root: 'C:/vault-title-undo' } as never
  const { result } = renderHook(() => useMemoNotes(vault, [], () => '', () => {}))
  await waitFor(() => expect(result.current.loaded).toBe(true))
  return { result, blocks: () => result.current.noteAt('노트/A.iwnote')?.blocks.length }
}

describe('제목으로 고친 노트의 되돌리기', () => {
  it('editNoteTitled 는 되돌릴 수 있고 같은 틱의 연속 호출도 이어진다', async () => {
    const { result, blocks } = await mounted()
    const add = (id: string) => result.current.editNoteTitled('A', (note) => ({ ...note, blocks: [...note.blocks, { id, kind: 'text', text: id }] }), false)
    act(() => { add('a'); add('b') })
    expect(blocks()).toBe(2)
    act(() => { undo() })
    expect(blocks()).toBeLessThan(2)
  })

  it('addToNoteTitled 는 되돌릴 수 있다', async () => {
    const { result, blocks } = await mounted()
    act(() => { result.current.addToNoteTitled('A', 'h1') })
    expect(blocks()).toBe(1)
    act(() => { undo() })
    expect(blocks()).toBe(0)
  })
})
