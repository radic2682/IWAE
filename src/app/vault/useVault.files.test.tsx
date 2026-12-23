// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openPdf, pickPdfFile } from '../../bridge/pdf'
import {
  listVaultTree,
  openVault,
  readLibrary,
  readSession,
  readVaultIndex,
  readVaultMetadata,
  readVaultSearchTextCache,
  readVaultTreeOrder,
  recentVaults,
  relinkDocument,
  loadSessions,
  writeSessionNamed,
  writeVaultIndex,
  writeVaultMetadata,
  writeVaultSearchTextCache,
  writeVaultTreeOrder,
  registerUnlistedVaultPdfs,
} from '../../bridge/vault'
import { moveVaultEntry, renameVaultFolder, trashVaultEntry, trashVaultFolder } from '../../bridge/vaultFiles'
import type { VaultIndexEntry } from '../../core/vaultIndex'
import { paneNode } from '../../core/layoutTree'
import { setWindowModeForTest } from '../../core/windowMode'
import { useFollowMovedMemoNotes, useSyncMemoNoteTabs } from '../notes/useMemoNoteTabs'
import type { Tab } from '../workspace/tabs'
import { useVault } from './useVault'

vi.mock('../../bridge/pdf', () => ({
  invalidateDocument: vi.fn(),
  openPdf: vi.fn(),
  pageTextOnly: vi.fn(),
  pickDocumentFile: vi.fn(),
  pickPdfFile: vi.fn(),
  registerKnownPdfs: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../bridge/vault', () => ({
  setVaultFileNoticeHandler: vi.fn(),
  quarantineVaultMetaFile: vi.fn(),
  VaultFileCorruptError: class VaultFileCorruptError extends Error {},
  addToLibrary: vi.fn(),
  registerUnlistedVaultPdfs: vi.fn().mockResolvedValue([]),
  updateLibraryPageCount: vi.fn().mockResolvedValue(null),
  attachPdfToLibrary: vi.fn(),
  attachMarkdownReference: vi.fn(),
  createNote: vi.fn(),
  createMarkdownFile: vi.fn(),
  listVaultTree: vi.fn(),
  openVault: vi.fn(),
  readLibrary: vi.fn(),
  readDocumentText: vi.fn(),
  readEagerSearchTexts: vi.fn(async () => []),
  searchTextOf: vi.fn((_path: string, source: string) => source),
  readSession: vi.fn(),
  loadSessions: vi.fn(),
  listSessionNames: vi.fn().mockResolvedValue([]),
  readSessionNamed: vi.fn(),
  writeSessionNamed: vi.fn(),
  writeSessionsMeta: vi.fn().mockResolvedValue(undefined),
  removeSessionNamed: vi.fn().mockResolvedValue(undefined),
  trashSessionNamed: vi.fn().mockResolvedValue(undefined),
  readVaultTreeOrder: vi.fn(),
  readVaultIndex: vi.fn(),
  readVaultMetadata: vi.fn(),
  readVaultSearchTextCache: vi.fn(),
  recentVaults: vi.fn(),
  relinkDocument: vi.fn(),
  writeSession: vi.fn(),
  writeVaultTreeOrder: vi.fn(),
  writeVaultIndex: vi.fn(),
  writeVaultMetadata: vi.fn(),
  writeVaultSearchTextCache: vi.fn(),
  subscribeVaultFile: vi.fn(() => () => undefined),
}))

// 복사 길(importPdfsAt)이 쓰는 파일 시스템: 기본은 jsdom 에서처럼 실패한다. 복사 시험이 이 값을 바꿔 쓴다
const fsMock = vi.hoisted(() => ({ copyFile: vi.fn(), exists: vi.fn(), mkdir: vi.fn() }))
vi.mock('@tauri-apps/plugin-fs', () => fsMock)
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/').replace(/\/{2,}/gu, '/') }))
vi.mock('./useVaultWatcher', () => ({ useVaultWatcher: vi.fn() }))
vi.mock('../../pdf/pdfOcrText', () => ({ recognizePdfPageText: vi.fn() }))
vi.mock('../../bridge/markdownCreate', () => ({ createMarkdownDocument: vi.fn() }))
vi.mock('../../bridge/vaultFiles', () => ({
  convertReferenceToCopy: vi.fn(),
  copyVaultEntryPath: vi.fn(),
  createVaultFolder: vi.fn(),
  duplicateVaultEntry: vi.fn(),
  moveVaultEntry: vi.fn(),
  renameVaultEntry: vi.fn(),
  trashVaultEntry: vi.fn(),
  trashVaultFolder: vi.fn(),
  renameVaultFolder: vi.fn(),
}))


const added = '2026-09-20T00:00:00.000Z'
const indexed = (id: string, kind: VaultIndexEntry['kind'], path: string): VaultIndexEntry => ({
  id, kind, storage: 'vault', path, displayName: path.split('/').at(-1)!, contentHash: null, size: null, modifiedAt: null, addedAt: added, missing: false,
})
const pdfEntry = {
  docId: 'pdf000000000', path: 'C:/Vault/Specs/a.pdf', sha256: 'a'.repeat(64), size: 1, pages: 1, title: 'a', addedAt: added,
  folderPath: 'Specs', attachmentPolicy: { kind: 'copy-current-folder' as const, folderPath: 'Specs' },
}
const entries = [indexed(pdfEntry.docId, 'pdf', 'Specs/a.pdf'), indexed('md1', 'markdown', 'Specs/n.md'), indexed('md2', 'markdown', 'top.md')]

const pdfTab: Tab = { id: pdfEntry.docId, title: 'a', kind: 'pdf' }
const secondView: Tab = { id: pdfEntry.docId + '#2', title: 'a', kind: 'pdf' }
const mdTab: Tab = { id: 'Specs/n.md', title: 'n', kind: 'markdown' }
const noteTab: Tab = { id: 'N/x.iwnote', title: 'x', kind: 'memoNote' }

beforeEach(() => {
  localStorage.clear()
  setWindowModeForTest(null)
  vi.mocked(loadSessions).mockImplementation(async () => ({ name: '기본', names: ['기본'], meta: { last: '기본', used: {} }, raw: await vi.mocked(readSession)({ root: 'C:/Vault' }) }))
  vi.mocked(writeSessionNamed).mockResolvedValue(undefined)
  vi.mocked(recentVaults).mockResolvedValue(['C:/Vault'])
  vi.mocked(openVault).mockResolvedValue({ root: 'C:/Vault' })
  vi.mocked(readLibrary).mockResolvedValue([pdfEntry])
  vi.mocked(listVaultTree).mockResolvedValue([{ path: 'Specs', isDirectory: true }, { path: 'Specs/a.pdf', isDirectory: false }, { path: 'Specs/n.md', isDirectory: false }, { path: 'top.md', isDirectory: false }])
  vi.mocked(readSession).mockResolvedValue({ pdfTabIds: [], noteTabIds: [], activePdfTabId: null, activeNoteTabId: null, sidebarCollapsed: false, sidebarPx: 280, leftFrac: 0.5 } as never)
  vi.mocked(readVaultTreeOrder).mockResolvedValue({})
  vi.mocked(writeVaultTreeOrder).mockResolvedValue(undefined)
  vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries })
  vi.mocked(writeVaultIndex).mockResolvedValue(undefined)
  vi.mocked(readVaultMetadata).mockResolvedValue({ version: 1, markdownTheme: 'light', fileActivity: {}, itemIcons: {} })
  vi.mocked(readVaultSearchTextCache).mockResolvedValue({ version: 2, documents: {} })
  vi.mocked(writeVaultSearchTextCache).mockResolvedValue(undefined)
  vi.mocked(writeVaultMetadata).mockResolvedValue(undefined)
  vi.mocked(openPdf).mockResolvedValue({ docId: pdfEntry.docId, sha256: pdfEntry.sha256, size: 1, title: 'a', pageCount: 1, pageSizes: [[1, 1]], hasText: false } as never)
})

/** 보는 화면(빈 칸) + 다른 화면(시험할 탭들) */
async function withOtherScreen(tabs: Tab[]) {
  const hook = renderHook(() => useVault())
  await waitFor(() => expect(hook.result.current.initializing).toBe(false))
  act(() => hook.result.current.screenOps.add({ name: '둘', layout: paneNode('other'), panes: { other: { tabs, activeId: tabs[0]!.id } }, channels: { other: 'blue' }, zoomed: null, floats: [] }, false))
  const other = () => hook.result.current.screens[1]!.panes.other!
  return { ...hook, other }
}

describe('useVault — 파일 변화는 모든 화면의 탭에 닿는다', () => {
  it('파일을 옮기면 보지 않는 화면의 탭도 새 경로를 따라간다', async () => {
    vi.mocked(moveVaultEntry).mockResolvedValue(indexed('md1', 'markdown', 'Archive/n.md'))
    const { result, other } = await withOtherScreen([mdTab])
    await act(async () => { await result.current.moveEntry('md1', 'Archive') })
    expect(other()).toMatchObject({ tabs: [{ id: 'Archive/n.md' }], activeId: 'Archive/n.md' })
  })

  it('폴더 이름을 바꾸면 보지 않는 화면의 탭도 따라간다', async () => {
    vi.mocked(renameVaultFolder).mockResolvedValue('Docs')
    const { result, other } = await withOtherScreen([mdTab])
    await act(async () => { await result.current.renameFolder('Specs', 'Docs') })
    expect(other().activeId).toBe('Docs/n.md')
  })

  it('PDF 를 휴지통에 넣으면 다른 화면의 탭과 두 번째 보기 탭도 닫는다', async () => {
    const { result, other } = await withOtherScreen([pdfTab, secondView, mdTab])
    await act(async () => { await result.current.trashEntry(pdfEntry.docId) })
    expect(trashVaultEntry).toHaveBeenCalled()
    expect(other().tabs).toEqual([mdTab])
  })

  it('폴더를 휴지통에 넣어도 안의 PDF 의 두 번째 보기 탭까지 모두 닫는다', async () => {
    vi.mocked(trashVaultFolder).mockResolvedValue([pdfEntry.docId, 'md1'])
    const { result, other } = await withOtherScreen([secondView, mdTab, noteTab])
    await act(async () => { await result.current.trashFolder('Specs') })
    expect(other().tabs).toEqual([noteTab])
  })

  it('메모 노트 탭 따라가기·맞추기도 모든 화면에 닿는다', async () => {
    const { result, other } = await withOtherScreen([noteTab])
    const follow = renderHook(() => useFollowMovedMemoNotes(result.current.setAllPanes))
    act(() => follow.result.current(new Map([['N/x.iwnote', 'N/y.iwnote']])))
    expect(other().activeId).toBe('N/y.iwnote')
    const none: never[] = []
    const setAll = result.current.setAllPanes
    renderHook(() => useSyncMemoNoteTabs(setAll, true, none))
    await waitFor(() => expect(other().tabs).toEqual([]))
  })
})

describe('useVault — 경로로 적은 Markdown 표시가 따라가게 알린다', () => {
  async function moves(run: (result: { current: ReturnType<typeof useVault> }) => Promise<unknown>) {
    const seen = vi.fn()
    const listen = (event: Event) => seen((event as CustomEvent).detail)
    const { result } = await withOtherScreen([mdTab])
    window.addEventListener('iwae:markdown-moved', listen)
    await act(async () => { await run(result) })
    window.removeEventListener('iwae:markdown-moved', listen)
    return seen.mock.calls.map(([detail]) => detail)
  }

  it('Markdown 파일을 옮기면 알린다', async () => {
    vi.mocked(moveVaultEntry).mockResolvedValue(indexed('md1', 'markdown', 'Archive/n.md'))
    await expect(moves((result) => result.current.moveEntry('md1', 'Archive'))).resolves.toEqual([{ moves: [{ from: 'Specs/n.md', to: 'Archive/n.md' }] }])
  })

  it('PDF 를 옮기면 알리지 않는다', async () => {
    vi.mocked(moveVaultEntry).mockResolvedValue(indexed(pdfEntry.docId, 'pdf', 'Archive/a.pdf'))
    await expect(moves((result) => result.current.moveEntry(pdfEntry.docId, 'Archive'))).resolves.toEqual([])
  })

  it('폴더를 바꾸면 안의 Markdown 만 한 번에 알린다', async () => {
    vi.mocked(renameVaultFolder).mockResolvedValue('Docs')
    await expect(moves((result) => result.current.renameFolder('Specs', 'Docs'))).resolves.toEqual([{ moves: [{ from: 'Specs/n.md', to: 'Docs/n.md' }] }])
  })
})

describe('useVault — 다시 연결', () => {
  it('다시 연결한 뒤 목록·색인을 새로 읽어 「찾을 수 없음」을 푼다', async () => {
    const { result } = await withOtherScreen([mdTab])
    vi.mocked(pickPdfFile).mockResolvedValue('C:/Vault/Specs/a.pdf')
    vi.mocked(relinkDocument).mockResolvedValue(pdfEntry)
    vi.mocked(registerUnlistedVaultPdfs).mockClear()
    await act(async () => { await result.current.relink(pdfEntry.docId) })
    expect(registerUnlistedVaultPdfs).toHaveBeenCalled()
    expect(result.current.error).toBeNull()
  })
})

describe('useVault — 늦게 끝난 새로 고침', () => {
  it('그 사이 Vault 를 닫았으면 결과를 버린다', async () => {
    const { result } = await withOtherScreen([mdTab])
    let release: (value: typeof pdfEntry[]) => void = () => undefined
    vi.mocked(readLibrary).mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
    let pending: Promise<void> = Promise.resolve()
    vi.mocked(readLibrary).mockClear()
    act(() => { pending = result.current.refreshVault() })
    await waitFor(() => expect(readLibrary).toHaveBeenCalled())
    act(() => result.current.closeVault())
    await act(async () => { release([pdfEntry]); await pending })
    expect(result.current.library).toEqual([])
  })
})
