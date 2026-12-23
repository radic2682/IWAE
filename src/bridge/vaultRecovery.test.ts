import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  emptyExpiredTrash,
  hasPendingVaultRecovery,
  listConflicts,
  listConflictsReport,
  listHistory,
  listVaultHistory,
  listTrash,
  listTrashReport,
  resolveConflict,
  restoreHistory,
  restoreTrash,
} from './vaultRecovery'
import { historyFileId, safeComponent } from './vaultHistoryId'
import { readLibrary, readVaultIndex, writeLibrary, writeVaultIndex } from './vault'

const fsMocks = vi.hoisted(() => ({
  exists: vi.fn(),
  readDir: vi.fn(),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
  rename: vi.fn(),
  mkdir: vi.fn(),
  remove: vi.fn(),
  copyFile: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
}))
const atomicWriteText = vi.hoisted(() => vi.fn())
const scanStorageRecovery = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/plugin-fs', () => fsMocks)
vi.mock('@tauri-apps/api/path', () => ({
  join: vi.fn(async (...parts: string[]) => parts.join('/').replaceAll('//', '/')),
}))
vi.mock('./storage', () => ({ atomicWriteText, scanStorageRecovery }))
vi.mock('./vault', () => ({
  readVaultIndex: vi.fn(),
  readLibrary: vi.fn(),
  writeLibrary: vi.fn(),
  writeVaultIndex: vi.fn(),
}))

const vault = { root: 'C:/Vault' }

describe('vault recovery bridge', () => {
  beforeEach(() => {
    Object.values(fsMocks).forEach((mock) => mock.mockReset())
    atomicWriteText.mockReset()
    scanStorageRecovery.mockReset()
    vi.mocked(readVaultIndex).mockReset()
    vi.mocked(writeVaultIndex).mockReset()
    // 복원할 자리(휴지통 밖)에는 파일이 없는 것이 보통이다
    fsMocks.exists.mockImplementation(async (path: string) => path.includes('/.iwae/'))
  })

  it('lists newest history snapshots first and restores through the atomic writer', async () => {
    fsMocks.readDir.mockResolvedValue([
      { name: '1000.bak', isDirectory: false },
      { name: '2000.bak', isDirectory: false },
    ])
    fsMocks.readTextFile.mockResolvedValue('{"version":2}')
    atomicWriteText.mockResolvedValue({ contentHash: 'hash', size: 13, modifiedAt: 3 })

    await expect(listHistory(vault, 'note-1')).resolves.toEqual([
      expect.objectContaining({ id: '2000.bak', createdAt: 2000, size: 13, preview: '{"version":2}' }),
      expect.objectContaining({ id: '1000.bak', createdAt: 1000, size: 13, preview: '{"version":2}' }),
    ])
    await restoreHistory(vault, {
      folder: 'note-1',
      fileId: 'note-1',
      snapshotId: '2000.bak',
      targetPath: 'C:/Vault/Notes/a.canvas',
    })

    expect(atomicWriteText).toHaveBeenCalledWith(expect.objectContaining({
      fileId: 'note-1',
      targetPath: 'C:/Vault/Notes/a.canvas',
      contents: '{"version":2}',
    }))
  })

  it('detects unfinished journals before the user starts editing', async () => {
    fsMocks.readDir.mockResolvedValue([])
    scanStorageRecovery.mockResolvedValue([{
      transactionId: 'tx-1',
      targetPath: 'C:/Vault/Notes/a.canvas',
    }])

    await expect(hasPendingVaultRecovery(vault)).resolves.toBe(true)
    expect(scanStorageRecovery).toHaveBeenCalledWith('C:/Vault/.iwae/journal')
  })

  it('restores a trashed file to its original path and retains other entries', async () => {
    const restoredEntry = {
      id: 'a', kind: 'canvas' as const, storage: 'vault' as const, path: 'Notes/a.canvas', displayName: 'A',
      contentHash: 'a'.repeat(64), size: 100, modifiedAt: '2026-09-27T00:00:00.000Z',
      addedAt: '2026-09-20T00:00:00.000Z', missing: false,
    }
    fsMocks.readTextFile.mockResolvedValue(JSON.stringify({
      version: 1,
      entries: [
        { id: 'a', originalPath: 'Notes/a.canvas', trashedPath: '.iwae/trash/a.canvas', deletedAt: '2026-09-27T00:00:00.000Z', indexEntry: restoredEntry },
        { id: 'b', originalPath: 'Notes/b.canvas', trashedPath: '.iwae/trash/b.canvas', deletedAt: '2026-09-27T00:00:00.000Z' },
      ],
    }))
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [] })

    await restoreTrash(vault, 'a')

    expect(fsMocks.rename).toHaveBeenCalledWith(
      'C:/Vault/.iwae/trash/a.canvas',
      'C:/Vault/Notes/a.canvas',
    )
    expect(fsMocks.writeTextFile).toHaveBeenCalledWith(
      'C:/Vault/.iwae/trash/index.json',
      expect.not.stringContaining('"id": "a"'),
    )
    expect(writeVaultIndex).toHaveBeenCalledWith(vault, { version: 1, entries: [restoredEntry] })
  })

  it('지운 폴더를 원래 자리로 되돌리고 안의 색인·Library 항목을 복원한다', async () => {
    const inner = {
      id: 'pdf-1', kind: 'pdf' as const, storage: 'vault' as const, path: 'Specs/spec.pdf', displayName: 'Spec',
      contentHash: 'a'.repeat(64), size: 100, modifiedAt: null, addedAt: '2026-09-20T00:00:00.000Z', missing: false,
    }
    const libraryEntry = { docId: 'pdf-1', path: 'C:/Vault/Specs/spec.pdf', sha256: 'a'.repeat(64), size: 100, pages: 3, title: 'Spec', addedAt: '2026-09-20T00:00:00.000Z', folderPath: 'Specs' }
    fsMocks.readTextFile.mockResolvedValue(JSON.stringify({
      version: 1,
      entries: [{
        id: 'f1', kind: 'folder', originalPath: 'Specs', trashedPath: '.iwae/trash/f1-Specs', deletedAt: '2026-09-27T00:00:00.000Z',
        indexEntries: [inner], libraryEntries: [libraryEntry],
      }],
    }))
    fsMocks.exists.mockImplementation(async (path: string) => path.endsWith('index.json'))
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [] })
    vi.mocked(readLibrary).mockResolvedValue([])

    await restoreTrash(vault, 'f1')

    expect(fsMocks.rename).toHaveBeenCalledWith('C:/Vault/.iwae/trash/f1-Specs', 'C:/Vault/Specs')
    expect(writeVaultIndex).toHaveBeenCalledWith(vault, { version: 1, entries: [inner] })
    expect(writeLibrary).toHaveBeenCalledWith(vault, [libraryEntry])
    expect(fsMocks.writeTextFile).toHaveBeenLastCalledWith(
      'C:/Vault/.iwae/trash/index.json',
      `${JSON.stringify({ version: 1, entries: [] }, null, 2)}\n`,
    )
  })

  it('복원하거나 목록을 다시 써도 휴지통 항목의 source 를 잃지 않는다', async () => {
    fsMocks.readTextFile.mockResolvedValue(JSON.stringify({
      version: 1,
      entries: [
        { id: 'a', originalPath: 'Notes/a.canvas', trashedPath: '.iwae/trash/a.canvas', deletedAt: '2026-09-27T00:00:00.000Z', source: 'context-menu-confirmed' },
        { id: 'f1', kind: 'folder', originalPath: 'Specs', trashedPath: '.iwae/trash/f1-Specs', deletedAt: '2026-09-27T00:00:00.000Z', source: 'folder-dialog-confirmed' },
      ],
    }))
    fsMocks.exists.mockImplementation(async (path: string) => path.endsWith('index.json'))
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [] })
    vi.mocked(readLibrary).mockResolvedValue([])
    await expect(listTrash(vault)).resolves.toMatchObject([{ source: 'context-menu-confirmed' }, { source: 'folder-dialog-confirmed' }])
    await restoreTrash(vault, 'f1')
    expect(fsMocks.writeTextFile).toHaveBeenLastCalledWith(
      'C:/Vault/.iwae/trash/index.json',
      expect.stringContaining('"source": "context-menu-confirmed"'),
    )
  })

  it('deletes only trash entries older than 30 days', async () => {
    fsMocks.readTextFile.mockResolvedValue(JSON.stringify({
      version: 1,
      entries: [
        { id: 'old', originalPath: 'old.canvas', trashedPath: '.iwae/trash/old.canvas', deletedAt: '2026-08-01T00:00:00.000Z' },
        { id: 'new', originalPath: 'new.canvas', trashedPath: '.iwae/trash/new.canvas', deletedAt: '2026-09-20T00:00:00.000Z' },
      ],
    }))

    await expect(emptyExpiredTrash(vault, new Date('2026-09-27T00:00:00.000Z'))).resolves.toBe(1)
    expect(fsMocks.remove).toHaveBeenCalledWith('C:/Vault/.iwae/trash/old.canvas')
    await expect(listTrash(vault)).resolves.toHaveLength(2)
  })

  it('lists conflict records and can apply the preserved incoming version', async () => {
    fsMocks.readDir.mockResolvedValue([{ name: 'tx-1.json', isDirectory: false }])
    fsMocks.readTextFile.mockImplementation(async (path: string) => (
      path.endsWith('.json') ? JSON.stringify({
        version: 1,
        id: 'tx-1',
        targetPath: 'C:/Vault/Notes/a.canvas',
        currentPath: 'C:/Vault/.iwae/conflicts/tx-1.current',
        incomingPath: 'C:/Vault/.iwae/conflicts/tx-1.incoming',
        createdAt: 1,
      }) : '{"local":true}'
    ))
    atomicWriteText.mockResolvedValue({ contentHash: 'hash', size: 14, modifiedAt: 2 })

    await expect(listConflicts(vault)).resolves.toEqual([
      expect.objectContaining({ id: 'tx-1', targetPath: 'C:/Vault/Notes/a.canvas' }),
    ])
    await resolveConflict(vault, 'tx-1', 'incoming')

    expect(atomicWriteText).toHaveBeenCalledWith(expect.objectContaining({
      targetPath: 'C:/Vault/Notes/a.canvas',
      contents: '{"local":true}',
    }))
    expect(fsMocks.remove).toHaveBeenCalledTimes(3)
  })

  it('skips an unreadable conflict record and counts it instead of failing the whole list', async () => {
    fsMocks.readDir.mockResolvedValue([{ name: 'empty.json', isDirectory: false }, { name: 'tx-2.json', isDirectory: false }])
    fsMocks.readTextFile.mockImplementation(async (path: string) => (
      path.endsWith('empty.json') ? '' : JSON.stringify({
        version: 1, id: 'tx-2', targetPath: 'C:/Vault/a.md', currentPath: 'c', incomingPath: 'i', createdAt: 5,
      })
    ))
    await expect(listConflictsReport(vault)).resolves.toMatchObject({ records: [{ id: 'tx-2' }], skipped: 1 })
    await expect(listConflicts(vault)).resolves.toHaveLength(1)
    scanStorageRecovery.mockResolvedValue([])
    await expect(hasPendingVaultRecovery(vault)).resolves.toBe(true)
  })

  it('lists good trash entries around one with a numeric deletedAt and writes the bad one back untouched', async () => {
    const bad = { id: 'bad', originalPath: 'b.md', trashedPath: '.iwae/trash/b.md', deletedAt: 1790000000000 }
    const good = { id: 'ok', originalPath: 'a.md', trashedPath: '.iwae/trash/a.md', deletedAt: '2026-09-20T00:00:00.000Z' }
    fsMocks.readTextFile.mockResolvedValue(JSON.stringify({ version: 1, entries: [bad, good] }))
    await expect(listTrashReport(vault)).resolves.toMatchObject({ entries: [{ id: 'ok' }], skipped: 1 })
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [] })
    await restoreTrash(vault, 'ok')
    const written = JSON.parse(fsMocks.writeTextFile.mock.calls.at(-1)![1] as string) as { entries: unknown[] }
    expect(written.entries).toEqual([bad])
  })

  it('keeps a trash index it cannot parse (copy aside) instead of failing the listing', async () => {
    fsMocks.readTextFile.mockResolvedValue('')
    await expect(listTrashReport(vault)).resolves.toMatchObject({ entries: [], skipped: 1 })
    await expect(listTrash(vault)).resolves.toEqual([])
  })

  it('never permanently deletes when the clock looks wrong (entries dated in the future)', async () => {
    fsMocks.readTextFile.mockResolvedValue(JSON.stringify({
      version: 1,
      entries: [
        { id: 'old', originalPath: 'old.canvas', trashedPath: '.iwae/trash/old.canvas', deletedAt: '2026-08-01T00:00:00.000Z' },
        { id: 'future', originalPath: 'f.canvas', trashedPath: '.iwae/trash/f.canvas', deletedAt: '2027-01-01T00:00:00.000Z' },
      ],
    }))
    await expect(emptyExpiredTrash(vault, new Date('2026-09-27T00:00:00.000Z'))).resolves.toBe(0)
    expect(fsMocks.remove).not.toHaveBeenCalled()
  })

})

const added = '2026-09-20T00:00:00.000Z'
const indexed = (id: string, path: string) => ({
  id, kind: 'markdown' as const, storage: 'vault' as const, path, displayName: id,
  contentHash: null, size: null, modifiedAt: null, addedAt: added, missing: false,
})

describe('휴지통 파일 복원', () => {
  const trashed = JSON.stringify({ version: 1, entries: [{ id: 'old', originalPath: 'A/x.md', trashedPath: '.iwae/trash/old-x.md', deletedAt: added }] })
  beforeEach(() => {
    Object.values(fsMocks).forEach((mock) => mock.mockReset())
    vi.mocked(writeVaultIndex).mockReset()
    fsMocks.readTextFile.mockResolvedValue(trashed)
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [] })
  })

  it('같은 자리에 파일이 있으면 거절하고 아무것도 바꾸지 않는다', async () => {
    fsMocks.exists.mockResolvedValue(true)
    await expect(restoreTrash(vault, 'old')).rejects.toThrow('같은 이름의 파일이 이미 있어 복원할 수 없습니다.')
    expect(fsMocks.rename).not.toHaveBeenCalled()
    expect(fsMocks.writeTextFile).not.toHaveBeenCalled()
    expect(writeVaultIndex).not.toHaveBeenCalled()
  })

  it('같은 자리에 있던 파일을 바깥에서 지웠으면 그 색인 줄을 대신해 되돌린다', async () => {
    fsMocks.exists.mockImplementation(async (path: string) => path.includes('/.iwae/'))
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [indexed('gone', 'a/X.md'), indexed('other', 'A/y.md')] })
    await restoreTrash(vault, 'old')
    expect(vi.mocked(writeVaultIndex).mock.calls[0]![1].entries.map((entry) => entry.id)).toEqual(['other', 'old'])
  })

  it('없어진 윗 폴더를 만들고 되돌린다', async () => {
    fsMocks.exists.mockImplementation(async (path: string) => path.includes('/.iwae/'))
    await restoreTrash(vault, 'old')
    expect(fsMocks.mkdir).toHaveBeenCalledWith('C:/Vault/A', { recursive: true })
    expect(fsMocks.rename).toHaveBeenCalledWith('C:/Vault/.iwae/trash/old-x.md', 'C:/Vault/A/x.md')
  })
})

describe('버전 기록', () => {
  beforeEach(() => {
    Object.values(fsMocks).forEach((mock) => mock.mockReset())
    atomicWriteText.mockReset()
    fsMocks.exists.mockResolvedValue(true)
    fsMocks.readTextFile.mockResolvedValue('before')
  })
  const folders = (names: string[]) => fsMocks.readDir.mockImplementation(async (path: string) => (
    path.endsWith('/history') ? names.map((name) => ({ name, isDirectory: true })) : [{ name: '1000.bak', isDirectory: false }]
  ))

  it('저장하는 쪽이 쓰는 fileId 로 만든 폴더를 찾는다', async () => {
    const editing = historyFileId('markdown-edit', 'C:/Vault/글/가.md')
    folders([safeComponent(editing), safeComponent('markdown-edit:C:/Vault/글/plan.md'), safeComponent('vault:글/plan.md'), 'metadata_index.json'])
    const { items } = await listVaultHistory(vault, [indexed('ga', '글/가.md'), indexed('na', '글/나.md'), indexed('plan', '글/plan.md')])
    expect(items.map((item) => item.owners.map((owner) => owner.entry.id))).toEqual([['ga'], ['plan'], ['plan']])
    expect(items[0]!.owners[0]).toMatchObject({ fileId: editing, targetPath: 'C:/Vault/글/가.md' })
  })

  it('옛 폴더 이름이 겹치면 해당하는 문서를 모두 돌려준다', async () => {
    folders([safeComponent('markdown-edit:C:/Vault/글/가.md')])
    const { items } = await listVaultHistory(vault, [indexed('ga', '글/가.md'), indexed('na', '글/나.md')])
    expect(items).toHaveLength(1)
    expect(items[0]!.owners.map((owner) => owner.entry.id)).toEqual(['ga', 'na'])
  })

  it('복원하기 전에 지금 내용을 기록으로 남기고 그 문서의 fileId 로 쓴다', async () => {
    fsMocks.readFile.mockResolvedValue(new Uint8Array([7]))
    await restoreHistory(vault, { folder: 'folder', fileId: 'markdown-edit:C:/Vault/가.md', snapshotId: '1000.bak', targetPath: 'C:/Vault/가.md' })
    expect(fsMocks.writeFile).toHaveBeenCalledWith(expect.stringMatching(/history\/folder\/\d+\.bak$/u), new Uint8Array([7]))
    expect(atomicWriteText).toHaveBeenCalledWith(expect.objectContaining({ fileId: 'markdown-edit:C:/Vault/가.md', targetPath: 'C:/Vault/가.md', contents: 'before' }))
  })
})
