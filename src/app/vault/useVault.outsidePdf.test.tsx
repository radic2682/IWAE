// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { editPdfPages, openPdf, outsideBackupDir, outsideSiblingPath, pdfFileHash, runPdfTool, type PdfDocMeta } from '../../bridge/pdf'
import {
  listVaultTree,
  openVault,
  readLibrary,
  readSession,
  readVaultIndex,
  readVaultMetadata,
  readVaultSearchTextCache,
  recentVaults,
  loadSessions,
  writeLibrary,
  writeSessionNamed,
  writeVaultIndex,
  writeSession,
  writeVaultMetadata,
  writeVaultSearchTextCache,
  writeVaultTreeOrder,
  readVaultTreeOrder,
} from '../../bridge/vault'
import { aliasDocIdFor, readPdfIdAliases, recordPdfIdAlias, writePdfIdAliases } from '../../core/pdfIdAliases'
import { setWindowModeForTest } from '../../core/windowMode'
import { useVault } from './useVault'

vi.mock('../../bridge/pdf', () => ({
  invalidateDocument: vi.fn(),
  openPdf: vi.fn(),
  pageTextIndex: vi.fn(),
  pickDocumentFile: vi.fn(),
  pickPdfFile: vi.fn(),
  editPdfPages: vi.fn(),
  runPdfTool: vi.fn(),
  pdfFileHash: vi.fn(),
  outsideBackupDir: vi.fn(),
  outsideSiblingPath: vi.fn(),
  markdownToPdf: vi.fn(),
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
  writeLibrary: vi.fn(),
  readCanvas: vi.fn(),
  writeCanvas: vi.fn(),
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

const fsMock = vi.hoisted(() => ({ copyFile: vi.fn(), exists: vi.fn(), mkdir: vi.fn(), writeTextFile: vi.fn() }))
vi.mock('@tauri-apps/plugin-fs', () => fsMock)
vi.mock('@tauri-apps/api/path', () => ({
  join: async (...parts: string[]) => parts.join('/').replace(/\/{2,}/gu, '/'),
  dirname: async (path: string) => path.replace(/[\\/][^\\/]*$/u, ''),
}))
vi.mock('./useVaultWatcher', () => ({ useVaultWatcher: vi.fn() }))
vi.mock('../../pdf/pdfOcrText', () => ({ recognizePdfPageText: vi.fn() }))
vi.mock('../../bridge/vaultFiles', () => ({
  convertReferenceToCopy: vi.fn(),
  copyVaultEntryPath: vi.fn(),
  createVaultFolder: vi.fn(),
  duplicateVaultEntry: vi.fn(),
  moveVaultEntry: vi.fn(),
  renameVaultEntry: vi.fn(),
  trashVaultEntry: vi.fn(),
}))

const vaultEntry = {
  docId: 'vaultdoc0001',
  path: 'C:/Vault/Papers/inside.pdf',
  sha256: 'a'.repeat(64),
  size: 100,
  pages: 4,
  title: 'Inside',
  addedAt: '2026-09-20T00:00:00.000Z',
}

const OUTSIDE_PATH = 'D:/Downloads/paper.pdf'
const OUTSIDE_SHA = 'c'.repeat(64)
const OUTSIDE_ID = OUTSIDE_SHA.slice(0, 12)
const EDITED_SHA = 'e'.repeat(64)
const APP_BACKUPS = 'C:/Users/me/AppData/Local/app/pdf-edits'

function metaOf(docId: string, sha256: string, title: string, pageCount = 4): PdfDocMeta {
  return { docId, sha256, size: 200, title, pageCount, pageSizes: Array.from({ length: pageCount }, () => [612, 792] as [number, number]), hasText: true } as PdfDocMeta
}

beforeEach(() => {
  localStorage.clear()
  setWindowModeForTest(null)
  for (const fn of [editPdfPages, openPdf, outsideBackupDir, outsideSiblingPath, pdfFileHash, runPdfTool, writeLibrary, writeVaultIndex, listVaultTree, fsMock.exists, fsMock.writeTextFile]) (fn as unknown as Mock).mockReset()
  vi.mocked(loadSessions).mockImplementation(async () => ({ name: '기본', names: ['기본'], meta: { last: '기본', used: {} }, raw: await vi.mocked(readSession)({ root: 'C:/Vault' }) }))
  vi.mocked(writeSessionNamed).mockImplementation(async (vault, _name, session) => vi.mocked(writeSession)(vault, session))
  vi.mocked(writeSession).mockResolvedValue(undefined)
  vi.mocked(recentVaults).mockResolvedValue(['C:/Vault'])
  vi.mocked(openVault).mockResolvedValue({ root: 'C:/Vault' })
  vi.mocked(readLibrary).mockResolvedValue([vaultEntry])
  vi.mocked(listVaultTree).mockResolvedValue([{ path: 'Papers', isDirectory: true }])
  vi.mocked(readSession).mockResolvedValue({ pdfTabIds: [], noteTabIds: [], activePdfTabId: null, activeNoteTabId: null, sidebarCollapsed: false, sidebarPx: 280, leftFrac: 0.5 } as never)
  vi.mocked(readVaultTreeOrder).mockResolvedValue({})
  vi.mocked(writeVaultTreeOrder).mockResolvedValue(undefined)
  vi.mocked(readVaultIndex).mockResolvedValue({
    version: 1,
    entries: [{ id: vaultEntry.docId, kind: 'pdf', storage: 'vault', path: 'Papers/inside.pdf', displayName: 'Inside', contentHash: vaultEntry.sha256, size: 100, modifiedAt: null, addedAt: vaultEntry.addedAt, missing: false }],
  })
  vi.mocked(writeVaultIndex).mockResolvedValue(undefined)
  vi.mocked(writeLibrary).mockResolvedValue(undefined)
  vi.mocked(readVaultMetadata).mockResolvedValue({ version: 1, markdownTheme: 'light', fileActivity: {}, itemIcons: {} })
  vi.mocked(readVaultSearchTextCache).mockResolvedValue({ version: 2, documents: {} })
  vi.mocked(writeVaultSearchTextCache).mockResolvedValue(undefined)
  vi.mocked(writeVaultMetadata).mockResolvedValue(undefined)
  vi.mocked(pdfFileHash).mockResolvedValue({ docId: OUTSIDE_ID, sha256: OUTSIDE_SHA, size: 200 })
  vi.mocked(openPdf).mockImplementation(async (path, docId) => {
    if (path === vaultEntry.path) return metaOf(docId ?? vaultEntry.docId, vaultEntry.sha256, 'Inside')
    return metaOf(docId ?? OUTSIDE_ID, OUTSIDE_SHA, 'Paper')
  })
  vi.mocked(outsideBackupDir).mockResolvedValue(APP_BACKUPS)
})

async function openedHook() {
  const hook = renderHook(() => useVault())
  await waitFor(() => expect(hook.result.current.initializing).toBe(false))
  // 시작할 때 Vault 가 한 일(목록 정리·열린 문서 읽기)은 시험 대상이 아니다
  for (const fn of [openPdf, writeLibrary, writeVaultIndex, listVaultTree]) (fn as unknown as Mock).mockClear()
  return hook
}

describe('openExternalPdf — 고친 파일을 처음의 문서 id 로 연다', () => {
  it('대응표에 있으면 그 id 로 한 번만 연다(해시 id 로 먼저 열어 두지 않는다)', async () => {
    vi.mocked(pdfFileHash).mockResolvedValue({ docId: EDITED_SHA.slice(0, 12), sha256: EDITED_SHA, size: 200 })
    writePdfIdAliases(recordPdfIdAlias([], { sha256: EDITED_SHA, docId: OUTSIDE_ID, at: '2026-12-01T00:00:00Z' }))
    const { result } = await openedHook()

    await act(async () => { await result.current.openExternalPdf(OUTSIDE_PATH) })

    // Vault 가 시작할 때 뒤에서 읽는 목록 PDF 는 바쁜 PC 에서 늦게 끼어들 수 있어 뺀다
    expect(vi.mocked(openPdf).mock.calls.filter(([path]) => path === OUTSIDE_PATH)).toEqual([[OUTSIDE_PATH, OUTSIDE_ID]])
    expect(result.current.openedDocs.map((doc) => doc.docId)).toEqual([OUTSIDE_ID])
    expect(result.current.outsidePdfPath(OUTSIDE_ID)).toBe(OUTSIDE_PATH)
  })

  it('대응표에 없으면 예전처럼 내용 해시 id 로 연다', async () => {
    const { result } = await openedHook()
    await act(async () => { await result.current.openExternalPdf(OUTSIDE_PATH) })
    expect(vi.mocked(openPdf).mock.calls).toEqual([[OUTSIDE_PATH, undefined]])
    expect(result.current.openedDocs.map((doc) => doc.docId)).toEqual([OUTSIDE_ID])
  })

  it('Vault 에 같은 내용이 있으면 밖의 파일은 열지 않고 Vault 항목을 연다', async () => {
    vi.mocked(pdfFileHash).mockResolvedValue({ docId: vaultEntry.sha256.slice(0, 12), sha256: vaultEntry.sha256, size: 100 })
    const { result } = await openedHook()
    await act(async () => { await result.current.openExternalPdf(OUTSIDE_PATH) })
    expect(vi.mocked(openPdf).mock.calls.map(([path]) => path)).toEqual([vaultEntry.path])
    expect(result.current.outsidePdfPath(vaultEntry.docId)).toBeUndefined()
  })
})

describe('쪽 편집·도구 — Vault 밖 PDF', () => {
  async function openOutside() {
    const hook = await openedHook()
    await act(async () => { await hook.result.current.openExternalPdf(OUTSIDE_PATH) })
    return hook
  }

  it('쪽 편집: 원본 파일을 제자리에서 고치고 원본은 앱 폴더에 두며 새 해시를 처음 id 로 적는다. Vault 목록은 건드리지 않는다', async () => {
    const edited = metaOf(OUTSIDE_ID, EDITED_SHA, 'Paper', 3)
    vi.mocked(editPdfPages).mockResolvedValue(edited)
    const { result } = await openOutside()

    const plan = [{ page: 0, rotate: 0 as const }]
    let meta: PdfDocMeta | undefined
    await act(async () => { meta = await result.current.editDocumentPages(OUTSIDE_ID, plan, () => null) })

    expect(meta).toBe(edited)
    expect(outsideBackupDir).toHaveBeenCalledWith(OUTSIDE_PATH)
    const [docId, path, backup, sentPlan] = vi.mocked(editPdfPages).mock.calls[0]!
    expect([docId, path, sentPlan]).toEqual([OUTSIDE_ID, OUTSIDE_PATH, plan])
    expect(backup.startsWith(`${APP_BACKUPS}/Paper-`)).toBe(true)
    expect(backup.startsWith('C:/Vault')).toBe(false)
    expect(writeLibrary).not.toHaveBeenCalled()
    expect(writeVaultIndex).not.toHaveBeenCalled()
    expect(aliasDocIdFor(readPdfIdAliases(), EDITED_SHA)).toBe(OUTSIDE_ID)
    expect(result.current.openedDocs.find((doc) => doc.docId === OUTSIDE_ID)?.sha256).toBe(EDITED_SHA)
  })

  it('연 뒤에 밖에서 바뀐 파일은 덮어쓰지 않고 다시 읽는다', async () => {
    const { result } = await openOutside()
    vi.mocked(pdfFileHash).mockResolvedValue({ docId: EDITED_SHA.slice(0, 12), sha256: EDITED_SHA, size: 300 })
    vi.mocked(openPdf).mockResolvedValue(metaOf(OUTSIDE_ID, EDITED_SHA, 'Paper', 7))

    await act(async () => { await expect(result.current.editDocumentPages(OUTSIDE_ID, [], () => null)).rejects.toThrow('밖에서 바뀌어') })

    expect(editPdfPages).not.toHaveBeenCalled()
    expect(result.current.openedDocs.find((doc) => doc.docId === OUTSIDE_ID)?.pageCount).toBe(7)
  })

  it('고친 뒤 같은 파일을 다시 열면 같은 문서 id 가 나온다(형광펜이 이어진다)', async () => {
    vi.mocked(editPdfPages).mockResolvedValue(metaOf(OUTSIDE_ID, EDITED_SHA, 'Paper', 3))
    const first = await openOutside()
    await act(async () => { await first.result.current.editDocumentPages(OUTSIDE_ID, [], () => null) })
    first.unmount()

    vi.mocked(pdfFileHash).mockResolvedValue({ docId: EDITED_SHA.slice(0, 12), sha256: EDITED_SHA, size: 150 })
    const second = await openedHook()
    await act(async () => { await second.result.current.openExternalPdf(OUTSIDE_PATH) })
    expect(vi.mocked(openPdf).mock.calls).toEqual([[OUTSIDE_PATH, OUTSIDE_ID]])
  })

  it('Vault 가 열려 있어도 Vault PDF 는 예전처럼 Vault 기록 폴더에 백업하고 목록을 고친다', async () => {
    vi.mocked(editPdfPages).mockResolvedValue(metaOf(vaultEntry.docId, 'f'.repeat(64), 'Inside', 3))
    const { result } = await openedHook()
    await act(async () => { await result.current.editDocumentPages(vaultEntry.docId, [], () => null) })
    const [, path, backup] = vi.mocked(editPdfPages).mock.calls[0]!
    expect(path).toBe(vaultEntry.path)
    expect(backup.startsWith('C:/Vault/.iwae/history/pdf-edits/Inside-')).toBe(true)
    expect(outsideBackupDir).not.toHaveBeenCalled()
    expect(writeLibrary).toHaveBeenCalledTimes(1)
    expect(readPdfIdAliases()).toEqual([])
  })

  it('원본에 적용하는 도구도 같다: 제자리, 앱 폴더 백업, 대응표', async () => {
    const edited = metaOf(OUTSIDE_ID, EDITED_SHA, 'Paper')
    vi.mocked(runPdfTool).mockResolvedValue({ path: OUTSIDE_PATH, meta: edited, report: { written: 1, skipped: 0, rasterized: 0, compressed: 0, sizeBefore: 0, sizeAfter: 0 } })
    const { result } = await openOutside()
    await act(async () => { await result.current.applyDocumentTool(OUTSIDE_ID, { kind: 'crop', left: 1, top: 1, right: 1, bottom: 1 }) })
    const [docId, , output] = vi.mocked(runPdfTool).mock.calls[0]!
    expect(docId).toBe(OUTSIDE_ID)
    expect(output).toMatchObject({ kind: 'inPlace', path: OUTSIDE_PATH })
    expect((output as { backup: string }).backup.startsWith(`${APP_BACKUPS}/Paper-`)).toBe(true)
    expect(aliasDocIdFor(readPdfIdAliases(), EDITED_SHA)).toBe(OUTSIDE_ID)
    expect(writeLibrary).not.toHaveBeenCalled()
  })

  it('새 PDF 는 원본 옆에 쓴다: 경로는 Rust 가 고르고 Vault 목록을 다시 읽지 않는다', async () => {
    vi.mocked(outsideSiblingPath).mockResolvedValue('D:/Downloads/Paper (압축).pdf')
    vi.mocked(runPdfTool).mockResolvedValue({ path: 'D:/Downloads/Paper (압축).pdf', meta: null, report: { written: 0, skipped: 0, rasterized: 0, compressed: 2, sizeBefore: 10, sizeAfter: 5 } })
    const { result } = await openOutside()

    let written = ''
    await act(async () => { written = await result.current.writeDocumentToolCopy(OUTSIDE_ID, { kind: 'compress', maxDpi: 150, quality: 70 }, '(압축)') })

    expect(written).toBe('D:/Downloads/Paper (압축).pdf')
    expect(outsideSiblingPath).toHaveBeenCalledWith(OUTSIDE_PATH, 'Paper (압축)', 'pdf', undefined)
    expect(vi.mocked(runPdfTool).mock.calls[0]![2]).toEqual({ kind: 'newFile', path: 'D:/Downloads/Paper (압축).pdf' })
    expect(listVaultTree).not.toHaveBeenCalled()
    expect(fsMock.exists).not.toHaveBeenCalled()
  })

  it('나누기 같은 하위 폴더 출력은 이름을 정리해 Rust 에 넘긴다', async () => {
    vi.mocked(outsideSiblingPath).mockResolvedValue('D:/Downloads/Paper 나눔/ch1.pdf')
    vi.mocked(runPdfTool).mockResolvedValue({ path: 'D:/Downloads/Paper 나눔/ch1.pdf', meta: null, report: { written: 0, skipped: 0, rasterized: 0, compressed: 0, sizeBefore: 0, sizeAfter: 0 } })
    const { result } = await openOutside()
    await act(async () => { await result.current.writeDocumentToolCopy(OUTSIDE_ID, { kind: 'extract', pages: [0] }, '(p.1)', 'Paper: 나눔?') })
    expect(outsideSiblingPath).toHaveBeenCalledWith(OUTSIDE_PATH, 'Paper (p.1)', 'pdf', 'Paper 나눔')
  })

  it('Vault PDF 의 새 PDF 는 예전처럼 원본 옆 폴더에서 겹치지 않는 이름을 고른다', async () => {
    vi.mocked(fsMock.exists).mockResolvedValueOnce(true).mockResolvedValue(false)
    vi.mocked(runPdfTool).mockResolvedValue({ path: 'C:/Vault/Papers/Inside (압축) (2).pdf', meta: null, report: { written: 0, skipped: 0, rasterized: 0, compressed: 0, sizeBefore: 0, sizeAfter: 0 } })
    const { result } = await openedHook()
    await act(async () => { await result.current.writeDocumentToolCopy(vaultEntry.docId, { kind: 'compress', maxDpi: 150, quality: 70 }, '(압축)') })
    expect(vi.mocked(runPdfTool).mock.calls[0]![2]).toEqual({ kind: 'newFile', path: 'C:/Vault/Papers/Inside (압축) (2).pdf' })
    expect(outsideSiblingPath).not.toHaveBeenCalled()
  })

  it('본문 Markdown 도 원본 옆에 쓴다', async () => {
    vi.mocked(outsideSiblingPath).mockResolvedValue('D:/Downloads/Paper.md')
    const { result } = await openOutside()
    let written = ''
    await act(async () => { written = await result.current.writeDocumentMarkdown(OUTSIDE_ID, '# Paper') })
    expect(written).toBe('D:/Downloads/Paper.md')
    expect(outsideSiblingPath).toHaveBeenCalledWith(OUTSIDE_PATH, 'Paper', 'md', undefined)
    expect(fsMock.writeTextFile).toHaveBeenCalledWith('D:/Downloads/Paper.md', '# Paper')
  })

  it('열린 적 없는 문서는 편집하지 못한다', async () => {
    const { result } = await openedHook()
    await expect(result.current.editDocumentPages('nope00000000', [], () => null)).rejects.toThrow('PDF를 열 수 없습니다')
    await expect(result.current.applyDocumentTool('nope00000000', { kind: 'unlock' })).rejects.toThrow('PDF를 열 수 없습니다')
    await expect(result.current.writeDocumentToolCopy('nope00000000', { kind: 'unlock' }, 'x')).rejects.toThrow('PDF를 열 수 없습니다')
    await expect(result.current.writeDocumentMarkdown('nope00000000', 'x')).rejects.toThrow('PDF를 열 수 없습니다')
  })
})
