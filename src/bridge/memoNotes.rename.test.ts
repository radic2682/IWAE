// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string>()
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/api/event', () => ({ emit: async () => undefined, listen: async () => () => undefined }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => files.has(path),
  readTextFile: async (path: string) => files.get(path) ?? '',
  rename: async (from: string, to: string) => { files.set(to, files.get(from) ?? ''); files.delete(from) },
}))

const vault = { root: 'C:/V' } as never

beforeEach(() => {
  files.clear()
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true })
})

describe('renaming a note keeps what the app knows about its content', () => {
  it('the renamed note is not seen as changed by another program', async () => {
    const { adoptMemoNoteText, inspectMemoNote, renameMemoNote } = await import('./memoNotes')
    files.set('C:/V/Notes/a.iwnote', '{"v":1}')
    adoptMemoNoteText(vault, 'Notes/a.iwnote', '{"v":1}')
    await renameMemoNote(vault, 'Notes/a.iwnote', 'Notes/b.iwnote')
    expect((await inspectMemoNote(vault, 'Notes/b.iwnote')).state).toBe('same')
  })

  it('every note in a renamed folder stays known', async () => {
    const { adoptMemoNoteText, inspectMemoNote, renameMemoNoteFolder } = await import('./memoNotes')
    files.set('C:/V/Notes/old/a.iwnote', '{"v":2}')
    adoptMemoNoteText(vault, 'Notes/old/a.iwnote', '{"v":2}')
    await renameMemoNoteFolder(vault, 'Notes/old', 'Notes/new', ['Notes/old/a.iwnote'])
    files.set('C:/V/Notes/new/a.iwnote', '{"v":2}')
    expect((await inspectMemoNote(vault, 'Notes/new/a.iwnote')).state).toBe('same')
  })
})

describe('대소문자만 바꾸기(Windows 는 대소문자를 가리지 않는다)', () => {
  it('노트와 폴더 모두 「이미 있습니다」로 막지 않는다', async () => {
    const fs = await import('@tauri-apps/plugin-fs')
    const lower = (path: string) => [...files.keys()].some((key) => key.toLowerCase() === path.toLowerCase())
    vi.spyOn(fs, 'exists').mockImplementation(async (path) => lower(String(path)))
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    const { renameMemoNote, renameMemoNoteFolder } = await import('./memoNotes')
    files.set('C:/V/Notes/todo.iwnote', '{}')
    await renameMemoNote(vault, 'Notes/todo.iwnote', 'Notes/TODO.iwnote')
    expect([...files.keys()]).toEqual(['C:/V/Notes/TODO.iwnote'])
    files.set('C:/V/Notes/work', '')
    await renameMemoNoteFolder(vault, 'Notes/work', 'Notes/Work', [])
    expect(files.has('C:/V/Notes/Work')).toBe(true)
    // 다른 파일의 이름으로는 여전히 막는다
    files.set('C:/V/Notes/b.iwnote', '{}')
    await expect(renameMemoNote(vault, 'Notes/b.iwnote', 'Notes/todo.iwnote')).rejects.toThrow()
    vi.restoreAllMocks()
  })
})
