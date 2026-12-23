import { describe, expect, it, vi } from 'vitest'
import { exportNotesAsMarkdown } from './markdownExportActions'

const files = vi.hoisted(() => new Set<string>())
const written = vi.hoisted(() => [] as string[])
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => files.has(path),
  mkdir: async () => undefined,
  writeFile: async () => undefined,
  writeTextFile: async (path: string) => { written.push(path) },
}))
vi.mock('../../bridge/window', () => ({ isDesktop: () => true }))
vi.mock('../../bridge/vault', () => ({ readPdfHighlights: async () => [], readLibrary: async () => [], readTranslationCache: async () => [], pickVaultFolder: vi.fn() }))
vi.mock('../../bridge/memoNotes', () => ({
  listMemoNoteTree: async () => ({ entries: [{ path: 'a.iwnote', title: '제목' }] }),
  readMemoNote: async () => ({ docId: '', blocks: [] }),
}))
vi.mock('../../bridge/pdf', () => ({ pageImageUrl: vi.fn() }))
vi.mock('../documents/exportEvidence', () => ({ createCanvasRasterizer: () => ({}) }))

describe('Markdown 내보내기', () => {
  it('있는 파일 · 그림 폴더는 덮어쓰지 않고 다음 이름을 쓴다', async () => {
    files.add('D:/out/제목.md')
    files.add('D:/out/제목 (2).assets')
    const result = await exportNotesAsMarkdown({ root: 'C:/Vault' }, { kind: 'vault' }, { folder: 'D:/out' })
    expect(result?.files).toEqual(['제목 (3).md'])
    expect(written).toEqual(['D:/out/제목 (3).md'])
  })
})
