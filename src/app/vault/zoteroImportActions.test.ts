import { describe, expect, it, vi } from 'vitest'
import { attachPdfToLibrary } from '../../bridge/vault'
import { importZoteroLibrary } from './zoteroImportActions'

vi.mock('../../bridge/vault', () => ({ readLibrary: async () => [], attachPdfToLibrary: vi.fn(async () => ({ docId: 'd' })) }))
vi.mock('../../bridge/pdf', () => ({ openPdf: async () => ({ sha256: 's', title: 't', pageCount: 1 }), pageTextIndex: vi.fn() }))
vi.mock('../../bridge/zotero', () => ({
  readZoteroLibrary: async () => ({ items: [{ key: 'K', title: 'T', creators: [], tags: [], collections: [], fields: {}, notes: [], attachments: [{ fileName: 'fulltext.pdf', path: 'D:/z/fulltext.pdf', annotations: [] }] }] }),
}))
vi.mock('../../core/zoteroImport', () => ({ zoteroFolderFor: () => 'Zotero', zoteroBibEntry: () => ({}), convertZoteroAnnotations: () => ({ highlights: [], memos: [] }) }))

describe('Zotero 가져오기', () => {
  it('같은 이름의 첨부는 번호를 붙여 복사하게 한다', async () => {
    await importZoteroLibrary('D:/z', { vault: { root: 'C:/V' }, colors: [], addHighlights: () => [], addToDocNote: vi.fn(), existingBibliography: () => undefined, saveBibliography: vi.fn() })
    expect(attachPdfToLibrary).toHaveBeenCalledWith({ root: 'C:/V' }, expect.objectContaining({ numberOnCollision: true }))
  })
})
