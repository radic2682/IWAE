// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VaultRecoveryDialog } from './VaultRecoveryDialog'
import { listConflictsReport, listVaultHistory, listTrashReport, resolveConflict, restoreHistory, restoreTrash } from '../../bridge/vaultRecovery'
import { readVaultIndex } from '../../bridge/vault'
import { flushCanvasSaves } from '../notes/useCanvasAutosave'

const storageMocks = vi.hoisted(() => ({
  scanStorageRecovery: vi.fn(),
  recoverStorageTransaction: vi.fn(),
}))

vi.mock('../../bridge/vaultRecovery', () => ({
  listConflictsReport: vi.fn(), listVaultHistory: vi.fn(), listTrashReport: vi.fn(), resolveConflict: vi.fn(), restoreHistory: vi.fn(), restoreTrash: vi.fn(),
}))
vi.mock('../../bridge/vault', () => ({ readVaultIndex: vi.fn() }))
vi.mock('../../bridge/storage', () => storageMocks)
vi.mock('../notes/useCanvasAutosave', () => ({ flushCanvasSaves: vi.fn() }))
vi.mock('../../bridge/vaultBackup', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../bridge/vaultBackup')>(),
  trashStats: vi.fn(async () => backupMocks.stats),
}))
const backupMocks = vi.hoisted(() => ({ stats: { entries: 0, notes: 0, files: 0, bytes: 0 } }))
vi.mock('@tauri-apps/api/path', () => ({ join: vi.fn(async (...parts: string[]) => parts.join('/')) }))

const mockConflicts = (records: Awaited<ReturnType<typeof listConflictsReport>>['records'], skipped = 0) => vi.mocked(listConflictsReport).mockResolvedValue({ records, skipped })
const mockTrash = (entries: Awaited<ReturnType<typeof listTrashReport>>['entries'], skipped = 0) => vi.mocked(listTrashReport).mockResolvedValue({ entries, skipped })

describe('VaultRecoveryDialog', () => {
  beforeEach(() => {
    storageMocks.scanStorageRecovery.mockResolvedValue([])
    storageMocks.recoverStorageTransaction.mockResolvedValue({ preservedPath: null })
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [] })
    vi.mocked(listVaultHistory).mockResolvedValue({ items: [], skipped: 0 })
    vi.mocked(flushCanvasSaves).mockReset().mockResolvedValue(undefined)
  })

  it('충돌과 휴지통을 보여주고 원본을 지우지 않는 해결 동작을 제공한다', async () => {
    mockConflicts([{
      version: 1, id: 'c1', targetPath: 'C:/Vault/a.canvas', currentPath: 'current', incomingPath: 'incoming',
      createdAt: 1, recordPath: 'record',
    }])
    mockTrash([{ id: 't1', originalPath: 'a.md', trashedPath: '.iwae/trash/a.md', deletedAt: '2026-09-27T00:00:00Z' }])
    vi.mocked(resolveConflict).mockResolvedValue(undefined)
    vi.mocked(restoreTrash).mockResolvedValue(undefined)

    const onRestored = vi.fn(async () => undefined)
    render(<VaultRecoveryDialog vault={{ root: 'C:/Vault' }} onRestored={onRestored} />)
    await screen.findByText('C:/Vault/a.canvas')
    fireEvent.click(screen.getByRole('button', { name: '두 버전 모두 보존' }))
    await waitFor(() => expect(resolveConflict).toHaveBeenCalledWith({ root: 'C:/Vault' }, 'c1', 'both'))
    fireEvent.click(screen.getByRole('button', { name: 'a.md 복원' }))
    await waitFor(() => expect(restoreTrash).toHaveBeenCalledWith({ root: 'C:/Vault' }, 't1'))
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1))
  })

  it('완료되지 않은 저장을 재시도하거나 사본으로 보존하거나 취소할 수 있다', async () => {
    mockConflicts([])
    mockTrash([])
    storageMocks.scanStorageRecovery
      .mockResolvedValueOnce([{
        version: 1,
        transactionId: 'tx-1',
        targetPath: 'C:/Vault/note.canvas',
        temporaryPath: 'C:/Vault/.iwae-tx-1.tmp',
        backupPath: 'C:/Vault/.iwae-tx-1.bak',
        stage: 'backup-created',
        createdAt: 1,
        journalPath: 'C:/Vault/.iwae/journal/tx-1.json',
      }])
      .mockResolvedValue([])
    storageMocks.recoverStorageTransaction.mockResolvedValue({ preservedPath: null })

    render(<VaultRecoveryDialog vault={{ root: 'C:/Vault' }} />)
    await screen.findByText(/C:\/Vault\/note\.canvas/u)
    fireEvent.click(screen.getByRole('button', { name: '저장 재시도' }))

    await waitFor(() => expect(storageMocks.recoverStorageTransaction).toHaveBeenCalledWith(
      'C:/Vault/.iwae/journal/tx-1.json',
      'retry',
    ))
  })

  it('파일별 버전의 시각·크기·미리보기를 보여주고 현재 파일로 복원한다', async () => {
    mockConflicts([])
    mockTrash([])
    vi.mocked(readVaultIndex).mockResolvedValue({
      version: 1,
      entries: [{
        id: 'note-1', kind: 'canvas', storage: 'vault', path: 'Notes/a.canvas', displayName: 'A note',
        contentHash: null, size: 100, modifiedAt: null, addedAt: '2026-09-27T00:00:00.000Z', missing: false,
      }],
    })
    const entry = (await readVaultIndex({ root: 'C:/Vault' })).entries[0]!
    vi.mocked(listVaultHistory).mockResolvedValue({ skipped: 0, items: [{
      snapshot: { id: '2000.bak', fileId: 'folder-1', path: 'C:/Vault/.iwae/history/folder-1/2000.bak', createdAt: 2000, size: 18, preview: '{"title":"before"}' },
      owners: [{ entry, fileId: 'canvas:x', targetPath: 'C:/Vault/Notes/a.canvas' }],
    }] })
    vi.mocked(restoreHistory).mockResolvedValue(undefined)

    render(<VaultRecoveryDialog vault={{ root: 'C:/Vault' }} />)
    await screen.findByText('A note')
    expect(screen.getByText('18 B')).toBeDefined()
    expect(screen.getByText('{"title":"before"}')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'A note 버전 복원' }))

    await waitFor(() => expect(restoreHistory).toHaveBeenCalledWith(
      { root: 'C:/Vault' },
      { folder: 'folder-1', fileId: 'canvas:x', snapshotId: '2000.bak', targetPath: 'C:/Vault/Notes/a.canvas' },
    ))
  })

  it('저장하지 못한 문서가 있으면 버전을 복원하지 않는다', async () => {
    mockConflicts([])
    mockTrash([])
    const entry = { id: 'a', kind: 'markdown' as const, storage: 'vault' as const, path: 'a.md', displayName: 'A', contentHash: null, size: null, modifiedAt: null, addedAt: '', missing: false }
    vi.mocked(listVaultHistory).mockResolvedValue({ skipped: 0, items: [{
      snapshot: { id: '1.bak', fileId: 'f', path: 'p', createdAt: 1, size: 1, preview: 'x' },
      owners: [{ entry, fileId: 'id', targetPath: 'C:/Vault/a.md' }],
    }] })
    vi.mocked(restoreHistory).mockClear()
    vi.mocked(flushCanvasSaves).mockRejectedValue(new Error('저장하지 못한 Markdown 문서가 있습니다: a.md'))
    render(<VaultRecoveryDialog vault={{ root: 'C:/Vault' }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'A 버전 복원' }))
    expect((await screen.findByRole('alert')).textContent).toContain('저장하지 못한')
    expect(restoreHistory).not.toHaveBeenCalled()
  })

  it('휴지통에 노트만 있으면 비어 있다고 하지 않는다', async () => {
    mockConflicts([])
    mockTrash([])
    backupMocks.stats = { entries: 0, notes: 2, files: 2, bytes: 10 }
    render(<VaultRecoveryDialog vault={{ root: 'C:/Vault' }} />)
    await screen.findByText(/휴지통에 노트 2개/u)
    expect(screen.queryByText('휴지통이 비어 있습니다.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /휴지통 비우기/u }))
    expect(screen.getByRole('alertdialog').textContent).toContain('노트 2개')
    backupMocks.stats = { entries: 0, notes: 0, files: 0, bytes: 0 }
  })

  it('한 목록을 읽지 못해도 나머지 목록은 보이고, 건너뛴 기록은 알려 준다', async () => {
    vi.mocked(listConflictsReport).mockRejectedValue(new Error('conflicts dir locked'))
    mockTrash([{ id: 't1', originalPath: 'a.md', trashedPath: '.iwae/trash/a.md', deletedAt: '2026-09-27T00:00:00Z' }], 2)
    render(<VaultRecoveryDialog vault={{ root: 'C:/Vault' }} />)
    await screen.findByRole('button', { name: 'a.md 복원' })
    expect(screen.getAllByRole('alert').map((node) => node.textContent).join(' ')).toContain('conflicts dir locked')
    expect(screen.getByText(/읽을 수 없는 휴지통 항목 2개/u)).toBeDefined()
  })

})
