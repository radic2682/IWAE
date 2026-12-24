// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openPdf, pageTextOnly, pickDocumentFile, registerKnownPdfs } from '../../bridge/pdf'
import {
  createMarkdownFile,
  createNote,
  listVaultTree,
  openVault,
  readLibrary,
  readDocumentText,
  readEagerSearchTexts,
  readSession,
  recentVaults,
  writeSession,
  loadSessions,
  writeSessionNamed,
  readVaultTreeOrder,
  readVaultIndex,
  readVaultMetadata,
  readVaultSearchTextCache,
  writeVaultTreeOrder,
  writeVaultIndex,
  writeVaultSearchTextCache,
  writeVaultMetadata,
  attachPdfToLibrary,
  attachMarkdownReference,
  quarantineVaultMetaFile,
  VaultFileCorruptError,
} from '../../bridge/vault'
import { useVault } from './useVault'
import { createMarkdownDocument } from '../../bridge/markdownCreate'
import { leaves, shapeOf } from '../../core/layoutTree'
import { tabsOf } from '../workspace/tabs'
import { setWindowModeForTest } from '../../core/windowMode'

/** 지금 칸 차례(왼쪽 위부터 0)의 칸의 탭 줄 */
const paneTabs = (result: { current: ReturnType<typeof useVault> }, index: number) => tabsOf(result.current.panes, leaves(result.current.paneLayout)[index]!)
const paneIds = (result: { current: ReturnType<typeof useVault> }) => leaves(result.current.paneLayout)
import { CANVAS_ENABLED } from '../../core/features'
import { useVaultWatcher } from './useVaultWatcher'
import { recognizePdfPageText } from '../../pdf/pdfOcrText'
import {
  convertReferenceToCopy,
  copyVaultEntryPath,
  createVaultFolder,
  duplicateVaultEntry,
  moveVaultEntry,
  renameVaultEntry,
  trashVaultEntry,
} from '../../bridge/vaultFiles'

vi.mock('../../bridge/pdf', () => ({
  invalidateDocument: vi.fn(),
  openPdf: vi.fn(),
  pageTextOnly: vi.fn(),
  pickDocumentFile: vi.fn(),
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
}))

const goodEntry = {
  docId: 'goodgoodgood',
  path: 'C:/Specs/good.pdf',
  sha256: 'a'.repeat(64),
  size: 100,
  pages: 10,
  title: 'Stored title',
  addedAt: '2026-09-20T00:00:00.000Z',
}

const missingEntry = {
  ...goodEntry,
  docId: 'missing00000',
  path: 'C:/Specs/missing.pdf',
  sha256: 'b'.repeat(64),
  title: 'Missing',
}

// 세션은 이름 붙은 파일이지만, 이 파일의 시험은 한 세션(「기본」)의 내용만 본다: 읽기는 readSession 의 값을, 쓰기는 writeSession 을 거친다
beforeEach(() => {
  vi.mocked(loadSessions).mockImplementation(async () => ({ name: '기본', names: ['기본'], meta: { last: '기본', used: {} }, raw: await vi.mocked(readSession)({ root: 'C:/Vault' }) }))
  vi.mocked(writeSessionNamed).mockReset()
  vi.mocked(writeSessionNamed).mockImplementation(async (vault, _name, session) => vi.mocked(writeSession)(vault, session))
})

describe('useVault — 시작 복원', () => {
  beforeEach(() => {
    // 예전 세션은 배치 id 를 localStorage 에 따로 적었다. 대부분의 시험은 좌우 둘로 쓰던 사람의 세션이다
    localStorage.clear()
    localStorage.setItem('iwae:pane-layout:v1', 'cols2')
    setWindowModeForTest(null)
    vi.mocked(recentVaults).mockReset()
    vi.mocked(openVault).mockReset()
    vi.mocked(readLibrary).mockReset()
    vi.mocked(readDocumentText).mockReset()
    vi.mocked(listVaultTree).mockReset()
    vi.mocked(readSession).mockReset()
    vi.mocked(writeSession).mockReset()
    vi.mocked(readVaultTreeOrder).mockReset()
    vi.mocked(readVaultIndex).mockReset()
    vi.mocked(readVaultMetadata).mockReset()
    vi.mocked(readVaultSearchTextCache).mockReset()
    vi.mocked(writeVaultTreeOrder).mockReset()
    vi.mocked(writeVaultIndex).mockReset()
    vi.mocked(writeVaultSearchTextCache).mockReset()
    vi.mocked(writeVaultMetadata).mockReset()
    vi.mocked(attachPdfToLibrary).mockReset()
    vi.mocked(attachMarkdownReference).mockReset()
    vi.mocked(openPdf).mockReset()
    vi.mocked(pageTextOnly).mockReset()
    vi.mocked(pickDocumentFile).mockReset()
    vi.mocked(recognizePdfPageText).mockReset()
    vi.mocked(convertReferenceToCopy).mockReset()
    vi.mocked(copyVaultEntryPath).mockReset()
    vi.mocked(createVaultFolder).mockReset()
    vi.mocked(duplicateVaultEntry).mockReset()
    vi.mocked(moveVaultEntry).mockReset()
    vi.mocked(trashVaultEntry).mockReset()

    vi.mocked(readDocumentText).mockResolvedValue('# Indexed Markdown\nHTTP content negotiation')
    vi.mocked(writeSession).mockResolvedValue(undefined)

    vi.mocked(recentVaults).mockResolvedValue(['C:/Vault'])
    vi.mocked(openVault).mockResolvedValue({ root: 'C:/Vault' })
    vi.mocked(readLibrary).mockResolvedValue([goodEntry, missingEntry])
    vi.mocked(listVaultTree).mockResolvedValue([
      { path: 'HTTP', isDirectory: true },
      { path: 'HTTP/OPTIONS.canvas', isDirectory: false },
      { path: 'HTTP/README.md', isDirectory: false },
    ])
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [missingEntry.docId, goodEntry.docId],
      noteTabIds: ['HTTP/OPTIONS.canvas'],
      activePdfTabId: goodEntry.docId,
      activeNoteTabId: 'HTTP/OPTIONS.canvas',
      sidebarCollapsed: true,
      sidebarPx: 310,
      leftFrac: 0.4,
    })
    vi.mocked(readVaultTreeOrder).mockResolvedValue({
      '': ['folder:HTTP', `pdf:${goodEntry.docId}`, `pdf:${missingEntry.docId}`],
      HTTP: ['note:HTTP/OPTIONS.canvas'],
    })
    vi.mocked(readVaultIndex).mockResolvedValue({
      version: 1,
      entries: [
        {
          id: goodEntry.docId,
          kind: 'pdf',
          storage: 'reference',
          path: goodEntry.path,
          displayName: goodEntry.title,
          contentHash: goodEntry.sha256,
          size: goodEntry.size,
          modifiedAt: null,
          addedAt: goodEntry.addedAt,
          missing: false,
        },
      ],
    })
    vi.mocked(readVaultMetadata).mockResolvedValue({ version: 1, markdownTheme: 'light', fileActivity: {}, itemIcons: {} })
    vi.mocked(readVaultSearchTextCache).mockResolvedValue({ version: 2, documents: {} })
    vi.mocked(writeVaultSearchTextCache).mockResolvedValue(undefined)
    vi.mocked(writeVaultMetadata).mockResolvedValue(undefined)
    vi.mocked(pageTextOnly).mockImplementation(async (_docId, pages) => pages.map((page) => `HTTP indexed PDF page ${page + 1}`))
    vi.mocked(recognizePdfPageText).mockResolvedValue('')
    vi.mocked(createVaultFolder).mockResolvedValue('HTTP/Protocol')
    vi.mocked(duplicateVaultEntry).mockResolvedValue({
      id: 'copy-pdf', kind: 'pdf', storage: 'vault', path: 'Copies/good copy.pdf',
      displayName: 'good copy', contentHash: goodEntry.sha256, size: goodEntry.size,
      modifiedAt: null, addedAt: '2026-09-27T00:00:00.000Z', missing: false,
    })
    vi.mocked(moveVaultEntry).mockResolvedValue({
      id: goodEntry.docId, kind: 'pdf', storage: 'vault', path: 'Archive/good.pdf',
      displayName: goodEntry.title, contentHash: goodEntry.sha256, size: goodEntry.size,
      modifiedAt: null, addedAt: goodEntry.addedAt, missing: false,
    })
    vi.mocked(convertReferenceToCopy).mockResolvedValue({
      id: goodEntry.docId, kind: 'pdf', storage: 'vault', path: 'Imported/good.pdf',
      displayName: goodEntry.title, contentHash: goodEntry.sha256, size: goodEntry.size,
      modifiedAt: null, addedAt: goodEntry.addedAt, missing: false,
    })
    vi.mocked(copyVaultEntryPath).mockResolvedValue('C:/Specs/good.pdf')
    vi.mocked(openPdf).mockImplementation(async (path) => {
      if (path === missingEntry.path) throw new Error('파일 없음')
      return {
        docId: goodEntry.docId,
        sha256: goodEntry.sha256,
        size: goodEntry.size,
        title: 'Current title',
        pageCount: goodEntry.pages,
        pageSizes: [[612, 792]],
        hasText: true,
      }
    })
  })

  it.skipIf(!CANVAS_ENABLED)('살아 있는 탭과 레이아웃을 복원하고 사라진 PDF만 건너뛴다', async () => {
    const { result } = renderHook(() => useVault())

    await waitFor(() => {
      expect(result.current.initializing).toBe(false)
    })

    expect(result.current.vault).toEqual({ root: 'C:/Vault' })
    expect(paneTabs(result, 0)).toEqual({
      // 탭 제목은 사이드바와 같은 Vault 표시 이름이다(파일 안 제목이 아니라).
      tabs: [{ id: goodEntry.docId, title: 'Stored title', kind: 'pdf' }],
      activeId: goodEntry.docId,
    })
    expect(paneTabs(result, 1)).toEqual({
      tabs: [{ id: 'HTTP/OPTIONS.canvas', title: 'OPTIONS', kind: 'canvas' }],
      activeId: 'HTTP/OPTIONS.canvas',
    })
    expect(result.current.missingDocIds).toEqual([missingEntry.docId])
    expect(result.current.sidebarCollapsed).toBe(true)
    expect(result.current.layout).toEqual({ sidebarPx: 310, leftFrac: 0.4 })
    expect(result.current.tree).toMatchObject([
      {
        id: 'folder:HTTP',
        children: [
          { id: 'note:HTTP/OPTIONS.canvas' },
          { kind: 'markdown', path: 'HTTP/README.md', storage: 'vault' },
        ],
      },
      { id: `pdf:${goodEntry.docId}` },
      { id: `pdf:${missingEntry.docId}` },
    ])
    expect(useVaultWatcher).toHaveBeenLastCalledWith(expect.objectContaining({
      vaultPath: 'C:/Vault',
      index: expect.arrayContaining([
        expect.objectContaining({ id: goodEntry.docId }),
        expect.objectContaining({ kind: 'canvas', path: 'HTTP/OPTIONS.canvas' }),
        expect.objectContaining({ kind: 'markdown', path: 'HTTP/README.md' }),
      ]),
    }))
    expect(writeVaultIndex).toHaveBeenCalledWith(
      { root: 'C:/Vault' },
      expect.objectContaining({
        entries: expect.arrayContaining([
          expect.objectContaining({ kind: 'canvas', path: 'HTTP/OPTIONS.canvas' }),
        ]),
      }),
    )
  })

  it.skipIf(CANVAS_ENABLED)('캔버스가 꺼져 있으면 세션의 캔버스 탭은 조용히 건너뛰고 나머지(문서 탭)는 그대로 되살린다', async () => {
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [goodEntry.docId],
      noteTabIds: ['HTTP/OPTIONS.canvas'],
      activePdfTabId: goodEntry.docId,
      activeNoteTabId: 'HTTP/OPTIONS.canvas',
      sidebarCollapsed: false,
      sidebarPx: 310,
      leftFrac: 0.5,
      panes: { left: ['HTTP/OPTIONS.canvas'], right: [goodEntry.docId], activeLeft: 'HTTP/OPTIONS.canvas', activeRight: goodEntry.docId },
    })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(result.current.error).toBeNull()
    const all = [0, 1].flatMap((index) => paneTabs(result, index).tabs.map((tab) => [tab.id, tab.kind]))
    expect(all).toEqual([[goodEntry.docId, 'pdf']])
    expect(all.some(([, kind]) => kind === 'canvas')).toBe(false)
  })

  it.skipIf(!CANVAS_ENABLED)('캔버스 탭을 세션 파일의 창 배치대로 되살린다(오른쪽 칸의 캔버스가 문서 칸으로 합쳐지지 않는다)', async () => {
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [goodEntry.docId],
      noteTabIds: ['HTTP/OPTIONS.canvas'],
      activePdfTabId: goodEntry.docId,
      activeNoteTabId: 'HTTP/OPTIONS.canvas',
      sidebarCollapsed: false,
      sidebarPx: 310,
      leftFrac: 0.5,
      panes: { left: ['HTTP/OPTIONS.canvas'], right: [goodEntry.docId], activeLeft: 'HTTP/OPTIONS.canvas', activeRight: goodEntry.docId },
    })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(paneTabs(result, 0).tabs.map((tab) => [tab.id, tab.kind])).toEqual([['HTTP/OPTIONS.canvas', 'canvas']])
    expect(paneTabs(result, 1).tabs.map((tab) => [tab.id, tab.kind])).toEqual([[goodEntry.docId, 'pdf']])
  })

  it('열린 Vault 의 PDF 목록(문서 id·절대 경로)을 PDF 스레드에 알리고, 닫으면 비운다', async () => {
    vi.mocked(registerKnownPdfs).mockClear()
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await waitFor(() =>
      expect(registerKnownPdfs).toHaveBeenCalledWith([
        { docId: goodEntry.docId, path: goodEntry.path },
        { docId: missingEntry.docId, path: missingEntry.path },
      ]),
    )
    act(() => result.current.closeVault())
    await waitFor(() => expect(vi.mocked(registerKnownPdfs).mock.calls.at(-1)).toEqual([[]]))
  })

  it('새 캔버스: createCanvasNote 는 만들기만 하고, addNote 는 openCanvas 가 있으면 그 길로(없으면 캔버스 패널에) 연다', async () => {
    vi.mocked(createNote).mockResolvedValue('HTTP/새 캔버스.canvas')
    const openCanvas = vi.fn()
    const { result } = renderHook(() => useVault({ openCanvas }))
    await waitFor(() => expect(result.current.initializing).toBe(false))
    const before = paneTabs(result, 1).tabs.map((tab) => tab.id)

    let created: { path: string; title: string } | undefined
    await act(async () => { created = await result.current.createCanvasNote('HTTP', '새 캔버스') })
    expect(created).toEqual({ path: 'HTTP/새 캔버스.canvas', title: '새 캔버스' })
    expect(openCanvas).not.toHaveBeenCalled()
    expect(paneTabs(result, 1).tabs.map((tab) => tab.id)).toEqual(before)

    await act(async () => { await result.current.addNote('HTTP', '새 캔버스') })
    expect(openCanvas).toHaveBeenCalledWith({ path: 'HTTP/새 캔버스.canvas', title: '새 캔버스' })
    expect(paneTabs(result, 1).tabs.map((tab) => tab.id)).toEqual(before)
  })

  it('새 캔버스: openCanvas 가 없으면 예전처럼 캔버스 패널에 탭으로 연다', async () => {
    vi.mocked(createNote).mockResolvedValue('HTTP/둘.canvas')
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await act(async () => { await result.current.addNote('HTTP', '둘') })
    expect(paneTabs(result, 1).tabs.map((tab) => tab.id)).toContain('HTTP/둘.canvas')
  })

  it('캔버스 편집 상태를 안정 ID의 watcher dirty 집합에 연결한다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    const watcherCall = vi.mocked(useVaultWatcher).mock.calls.at(-1)?.[0]
    const canvasId = watcherCall?.index.find((entry) => entry.path === 'HTTP/OPTIONS.canvas')?.id
    expect(canvasId).toBeDefined()

    act(() => result.current.setFileDirty('HTTP/OPTIONS.canvas', true))
    expect(vi.mocked(useVaultWatcher).mock.calls.at(-1)?.[0].dirtyIds).toContain(canvasId)

    act(() => result.current.setFileDirty('HTTP/OPTIONS.canvas', false))
    expect(vi.mocked(useVaultWatcher).mock.calls.at(-1)?.[0].dirtyIds).not.toContain(canvasId)
  })

  it('탭으로 연 메모 노트는 저장된 패널 자리와 활성 탭 그대로 복원한다(이름은 경로에서 따 둔다)', async () => {
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [],
      noteTabIds: [],
      memoNoteTabIds: ['노트/전원.iwnote', '노트/회의/점검.iwnote'],
      activePdfTabId: null,
      activeNoteTabId: null,
      sidebarCollapsed: false,
      sidebarPx: 280,
      leftFrac: 0.5,
      panes: { left: ['노트/회의/점검.iwnote'], right: ['노트/전원.iwnote'], activeLeft: '노트/회의/점검.iwnote', activeRight: '노트/전원.iwnote' },
    })

    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    expect(paneTabs(result, 0)).toEqual({ tabs: [{ id: '노트/회의/점검.iwnote', title: '점검', kind: 'memoNote' }], activeId: '노트/회의/점검.iwnote' })
    expect(paneTabs(result, 1)).toEqual({ tabs: [{ id: '노트/전원.iwnote', title: '전원', kind: 'memoNote' }], activeId: '노트/전원.iwnote' })
  })

  it('창마다 색 채널과 미리보기 탭 표시를 세션에서 되살린다', async () => {
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [],
      noteTabIds: [],
      memoNoteTabIds: ['노트/전원.iwnote', '노트/회의/점검.iwnote'],
      previewTabIds: ['노트/회의/점검.iwnote'],
      paneChannels: { left: 'green', right: null, third: 'blue', fourth: 'orange' },
      activePdfTabId: null,
      activeNoteTabId: null,
      sidebarCollapsed: false,
      sidebarPx: 280,
      leftFrac: 0.5,
      panes: { left: ['노트/회의/점검.iwnote'], right: ['노트/전원.iwnote'], activeLeft: '노트/회의/점검.iwnote', activeRight: '노트/전원.iwnote' },
    })

    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    // 예전 세션의 칸 이름별 색은 칸 차례대로 새 칸 id 에 이어진다(left → 0번, right → 1번)
    const [first, second] = paneIds(result)
    expect(result.current.channels).toEqual({ [first!]: 'green', [second!]: null })
    expect(paneTabs(result, 0).tabs[0]!.preview).toBe(true)
    expect(paneTabs(result, 1).tabs[0]!.preview).toBeUndefined()
  })

  it('예전 세션(채널 없음)은 모든 창이 파랑이고, 채널을 바꾸면 세션에 저장한다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    const [first, second] = paneIds(result)
    expect(result.current.channels).toEqual({ [first!]: 'blue', [second!]: 'blue' })

    act(() => result.current.setChannels((current) => ({ ...current, [second!]: 'orange' })))
    await waitFor(() => expect(vi.mocked(writeSession)).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ paneState: expect.objectContaining({ [second!]: expect.objectContaining({ channel: 'orange' }) }) }),
    ))
  })

  it('이전 세션의 노트 쪽 Markdown 탭도 문서 탭으로 옮겨 복원한다', async () => {
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [],
      noteTabIds: ['HTTP/README.md'],
      activePdfTabId: null,
      activeNoteTabId: 'HTTP/README.md',
      sidebarCollapsed: false,
      sidebarPx: 280,
      leftFrac: 0.5,
    })
    vi.mocked(readDocumentText).mockResolvedValue('# Restored')

    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    expect(paneTabs(result, 0)).toEqual({
      tabs: [{ id: 'HTTP/README.md', title: 'README', kind: 'markdown' }],
      activeId: 'HTTP/README.md',
    })
    expect(paneTabs(result, 1)).toEqual({
      tabs: [],
      activeId: null,
    })
    expect(result.current.markdownSources).toEqual({ 'HTTP/README.md': '# Restored' })
  })

  it('Vault 안 Markdown 탭은 복원해도 사이드바와 같은 표시 이름을 제목으로 쓴다', async () => {
    const inside = {
      id: '1f2f9a52-6f55-4c0a-8e2c-0a3c8c5f7d11',
      kind: 'markdown' as const,
      storage: 'vault' as const,
      path: 'HTTP/README.md',
      displayName: 'Handbook',
      contentHash: 'd'.repeat(64),
      size: 12,
      modifiedAt: null,
      addedAt: '2026-09-30T00:00:00.000Z',
      missing: false,
    }
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [],
      noteTabIds: ['HTTP/README.md'],
      activePdfTabId: null,
      activeNoteTabId: 'HTTP/README.md',
      sidebarCollapsed: false,
      sidebarPx: 280,
      leftFrac: 0.5,
    })
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [inside] })
    vi.mocked(readDocumentText).mockResolvedValue('# Restored')

    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    expect(paneTabs(result, 0).tabs[0]?.title).toBe('Handbook')
  })

  it('외부 Markdown reference 탭을 안정 ID로 다시 읽어 복원한다', async () => {
    const external = {
      id: '8cc94e6f-13da-4fd3-87a8-4e61bcb82239',
      kind: 'markdown' as const,
      storage: 'reference' as const,
      path: 'C:/External/Architecture.markdown',
      displayName: 'Architecture',
      contentHash: 'c'.repeat(64),
      size: 32,
      modifiedAt: null,
      addedAt: '2026-09-30T00:00:00.000Z',
      missing: false,
    }
    vi.mocked(readSession).mockResolvedValue({
      pdfTabIds: [external.path],
      noteTabIds: [],
      activePdfTabId: external.path,
      activeNoteTabId: null,
      sidebarCollapsed: false,
      sidebarPx: 280,
      leftFrac: 0.5,
    })
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [external] })
    vi.mocked(readDocumentText).mockResolvedValue('# External')

    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    expect(readDocumentText).toHaveBeenCalledWith({ root: 'C:/Vault' }, external.id)
    expect(paneTabs(result, 0)).toEqual({
      tabs: [{ id: external.path, title: external.displayName, kind: 'markdown' }],
      activeId: external.path,
    })
    expect(result.current.markdownSources).toEqual({ [external.path]: '# External' })
  })

  it('색인 다시 만들기는 「여는 중」 화면으로 바꾸지 않는다(설정 창이 남는다)', async () => {
    const seen: boolean[] = []
    const { result } = renderHook(() => { const vault = useVault(); seen.push(vault.initializing); return vault })
    await waitFor(() => expect(result.current.initializing).toBe(false))
    seen.length = 0
    await act(() => result.current.rebuildSearchIndex())
    expect(seen.length).toBeGreaterThan(0)
    expect(seen).not.toContain(true)
    expect(result.current.vault).toEqual({ root: 'C:/Vault' })
  })

  it('문서 목록·트리 순서·설정 파일이 깨져 있어도 Vault 는 열리고, 깨진 파일은 따로 옮겨 둔다', async () => {
    vi.mocked(readLibrary).mockRejectedValue(new VaultFileCorruptError('empty'))
    vi.mocked(readVaultTreeOrder).mockRejectedValue(new VaultFileCorruptError('empty'))
    vi.mocked(readVaultMetadata).mockRejectedValue(new VaultFileCorruptError('truncated'))
    vi.mocked(quarantineVaultMetaFile).mockResolvedValue('aside.json')
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(result.current.vault).not.toBeNull()
    expect(result.current.error).toBeNull()
    expect(vi.mocked(quarantineVaultMetaFile).mock.calls.map(([, name]) => name).sort()).toEqual(['library.json', 'metadata.json', 'tree-order.json'])
  })

  it('재정렬 상태를 즉시 반영하고 안정 ID 순서를 vault에 저장한다', async () => {
    vi.mocked(readVaultTreeOrder).mockResolvedValue({ '': [`pdf:${missingEntry.docId}`, `pdf:${goodEntry.docId}`, 'folder:HTTP'] })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    await act(async () => {
      await result.current.reorderTreeNode({
        parentPath: '',
        nodeId: `pdf:${goodEntry.docId}`,
        targetNodeId: `pdf:${missingEntry.docId}`,
        position: 'before',
      })
    })

    expect(result.current.tree.map((node) => node.id)).toEqual([
      `pdf:${goodEntry.docId}`,
      `pdf:${missingEntry.docId}`,
      'folder:HTTP',
    ])
    expect(writeVaultTreeOrder).toHaveBeenCalledWith(
      { root: 'C:/Vault' },
      expect.objectContaining({
        '': [`pdf:${goodEntry.docId}`, `pdf:${missingEntry.docId}`, 'folder:HTTP'],
      }),
    )
  })

  it('여러 항목을 한 폴더에 놓으면 차례대로 옮기고 순서를 한 번에 저장한다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(moveVaultEntry).mockClear()
    vi.mocked(writeVaultTreeOrder).mockClear().mockResolvedValue(undefined)

    await act(async () => {
      await result.current.placeTreeNodes(
        [{ nodeId: `pdf:${missingEntry.docId}`, fromParent: '' }, { nodeId: `pdf:${goodEntry.docId}`, fromParent: '' }],
        { toParent: 'HTTP', targetNodeId: null, position: 'inside' },
      )
    })

    expect(vi.mocked(moveVaultEntry).mock.calls.map((call) => call[1])).toEqual([missingEntry.docId, goodEntry.docId])
    expect(writeVaultTreeOrder).toHaveBeenCalledTimes(1)
    const saved = vi.mocked(writeVaultTreeOrder).mock.calls[0]![1] as Record<string, string[]>
    expect(saved.HTTP!.slice(-2)).toEqual([`pdf:${missingEntry.docId}`, `pdf:${goodEntry.docId}`])
    expect(saved['']).not.toContain(`pdf:${goodEntry.docId}`)
  })

  it('선택한 PDF 첨부 정책 payload를 bridge에 그대로 전달한다', async () => {
    const policy = { kind: 'copy-another-folder' as const, folderPath: 'Archive/PDF' }
    vi.mocked(pickDocumentFile).mockResolvedValue('C:/Specs/source.pdf')
    vi.mocked(openPdf).mockImplementation(async (path) => path === goodEntry.path
      ? {
          docId: goodEntry.docId,
          sha256: goodEntry.sha256,
          size: goodEntry.size,
          title: goodEntry.title,
          pageCount: goodEntry.pages,
          pageSizes: [[612, 792]],
          hasText: true,
        }
      : {
          docId: 'attached0001',
          sha256: 'd'.repeat(64),
          size: 200,
          title: 'Source',
          pageCount: 3,
          pageSizes: [[612, 792]],
          hasText: true,
        })
    vi.mocked(attachPdfToLibrary).mockResolvedValue({
      ...goodEntry,
      docId: 'attached0001',
      path: 'C:/Vault/Archive/PDF/source.pdf',
      title: 'Source',
      pages: 3,
      folderPath: 'Archive/PDF',
      attachmentPolicy: policy,
    })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(readLibrary).mockResolvedValue([goodEntry, missingEntry, { ...goodEntry, docId: 'attached0001', path: 'C:/Specs/source.pdf' }])
    vi.mocked(writeVaultIndex).mockClear()

    await act(async () => {
      await result.current.addDocument(policy)
    })

    expect(attachPdfToLibrary).toHaveBeenCalledWith(
      { root: 'C:/Vault' },
      {
        sourcePath: 'C:/Specs/source.pdf',
        title: 'Source',
        pages: 3,
        policy,
      },
    )
    // 새 문서가 바로 Vault 목록(index)에 올라간다
    expect(vi.mocked(writeVaultIndex).mock.calls.at(-1)?.[1].entries.map((entry) => entry.id)).toContain('attached0001')
  })

  it('내용이 같은 문서가 이미 있으면 추가하지 않고 그 항목의 이름으로 연다', async () => {
    vi.mocked(recentVaults).mockResolvedValue(['C:/Vault'])
    vi.mocked(openVault).mockResolvedValue({ root: 'C:/Vault' })
    vi.mocked(readLibrary).mockResolvedValue([goodEntry])
    vi.mocked(listVaultTree).mockResolvedValue([])
    vi.mocked(readSession).mockResolvedValue(null)
    vi.mocked(pickDocumentFile).mockResolvedValue('C:/Else/dup of good.pdf')
    vi.mocked(openPdf).mockResolvedValue({ docId: goodEntry.docId, sha256: goodEntry.sha256, size: 100, title: 'dup of good', pageCount: 10, pageSizes: [[612, 792]], hasText: true })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    await act(async () => {
      await result.current.addDocument()
    })

    expect(attachPdfToLibrary).not.toHaveBeenCalled()
    expect(paneTabs(result, 0).tabs.map((tab) => tab.title)).toEqual(['Stored title'])
  })

  it.skipIf(!CANVAS_ENABLED)('Markdown을 읽어 왼쪽 문서 탭에 열고 원문을 별도 읽기 상태로 보관한다', async () => {
    vi.mocked(readDocumentText).mockResolvedValue('# HTTP')
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    await act(async () => {
      await result.current.openMarkdown({
        id: 'markdown:HTTP/README.md',
        kind: 'markdown',
        name: 'README',
        path: 'HTTP/README.md',
        storage: 'vault',
        indexId: 'HTTP/README.md',
      })
    })

    expect(readDocumentText).toHaveBeenCalledWith({ root: 'C:/Vault' }, 'HTTP/README.md')
    expect(result.current.markdownSources).toEqual({ 'HTTP/README.md': '# HTTP' })
    expect(paneTabs(result, 0)).toEqual({
      tabs: [
        { id: goodEntry.docId, title: 'Stored title', kind: 'pdf' },
        { id: 'HTTP/README.md', title: 'README', kind: 'markdown' },
      ],
      activeId: 'HTTP/README.md',
    })
    expect(paneTabs(result, 1)).toEqual({
      tabs: [{ id: 'HTTP/OPTIONS.canvas', title: 'OPTIONS', kind: 'canvas' }],
      activeId: 'HTTP/OPTIONS.canvas',
    })
  })

  it('드롭한 PDF와 Markdown을 독립적으로 가져오고 마지막에 한 번만 트리를 새로 읽는다', async () => {
    const attachedPdf = {
      ...goodEntry,
      docId: 'dropped-pdf',
      path: 'C:/External/drop.pdf',
      sha256: 'd'.repeat(64),
      title: 'drop',
      pages: 2,
      attachmentPolicy: { kind: 'reference' as const },
    }
    const attachedMarkdown = {
      id: '8cc94e6f-13da-4fd3-87a8-4e61bcb82239',
      kind: 'markdown' as const,
      storage: 'reference' as const,
      path: 'C:/External/notes.md',
      displayName: 'notes.md',
      contentHash: 'e'.repeat(64),
      size: 20,
      modifiedAt: null,
      addedAt: '2026-09-30T00:00:00.000Z',
      missing: false,
    }
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(readLibrary).mockClear()
    vi.mocked(listVaultTree).mockClear()
    vi.mocked(readVaultIndex).mockClear()
    vi.mocked(openPdf).mockImplementation(async (path) => {
      if (path === 'C:/External/broken.pdf') throw new Error('broken')
      return {
        docId: attachedPdf.docId,
        sha256: attachedPdf.sha256,
        size: attachedPdf.size,
        title: attachedPdf.title,
        pageCount: attachedPdf.pages,
        pageSizes: [[612, 792]],
        hasText: true,
      }
    })
    vi.mocked(attachPdfToLibrary).mockResolvedValue(attachedPdf)
    vi.mocked(attachMarkdownReference).mockResolvedValue(attachedMarkdown)
    vi.mocked(readLibrary).mockResolvedValue([goodEntry, attachedPdf])
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [attachedMarkdown] })

    let summary: Awaited<ReturnType<typeof result.current.importDroppedDocuments>> | undefined
    await act(async () => {
      summary = await result.current.importDroppedDocuments([
        'C:/External/drop.pdf',
        'C:/External/notes.md',
        'C:/External/broken.pdf',
        'C:/External/image.png',
      ])
    })

    expect(summary).toEqual({ imported: 2, rejected: 1, failed: 1 })
    expect(attachPdfToLibrary).toHaveBeenCalledOnce()
    expect(attachMarkdownReference).toHaveBeenCalledOnce()
    expect(readLibrary).toHaveBeenCalledOnce()
    expect(listVaultTree).toHaveBeenCalledOnce()
    expect(readVaultIndex).toHaveBeenCalledOnce()
    expect(result.current.tree).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: `markdown:${attachedMarkdown.id}` }),
    ]))
  })

  const attachedText = (name: string, kind: 'markdown' | 'other' = 'other') => ({
    id: '8cc94e6f-13da-4fd3-87a8-4e61bcb82240',
    kind,
    storage: 'reference' as const,
    path: `C:/External/${name}`,
    displayName: name,
    contentHash: 'e'.repeat(64),
    size: 20,
    modifiedAt: null,
    addedAt: '2026-09-30T00:00:00.000Z',
    missing: false,
  })

  it('드롭한 txt·html·xml 도 Markdown 과 같은 참조 등록 길로 가져와 읽기 탭으로 연다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    for (const name of ['memo.txt', 'page.html', 'data.xml']) {
      const entry = attachedText(name)
      vi.mocked(attachMarkdownReference).mockResolvedValueOnce(entry)
      vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [entry] })
      let summary: Awaited<ReturnType<typeof result.current.importDroppedDocuments>> | undefined
      await act(async () => { summary = await result.current.importDroppedDocuments([entry.path]) })
      expect(summary).toEqual({ imported: 1, rejected: 0, failed: 0 })
      expect(attachMarkdownReference).toHaveBeenLastCalledWith(expect.anything(), entry.path)
      expect(paneTabs(result, 0).tabs.some((tab) => tab.id === entry.path && tab.kind === 'markdown' && tab.title === name)).toBe(true)
    }
  })

  it('Office 문서(docx)와 알 수 없는 확장자는 가져오지 않고 건너뛴 수로 센다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    let summary: Awaited<ReturnType<typeof result.current.importDroppedDocuments>> | undefined
    await act(async () => { summary = await result.current.importDroppedDocuments(['C:/x/a.docx', 'C:/x/b.bin']) })
    expect(summary).toEqual({ imported: 0, rejected: 2, failed: 0 })
    expect(attachMarkdownReference).not.toHaveBeenCalled()
  })

  it('문서 추가: 열기 창에서 txt 를 고르면 끌어 놓기와 같은 길로 참조 등록하고 연다', async () => {
    const entry = attachedText('memo.txt')
    vi.mocked(pickDocumentFile).mockResolvedValue(entry.path)
    vi.mocked(attachMarkdownReference).mockResolvedValue(entry)
    vi.mocked(readVaultIndex).mockResolvedValue({ version: 1, entries: [entry] })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await act(async () => { await result.current.addDocument() })
    expect(attachMarkdownReference).toHaveBeenCalledWith(expect.anything(), entry.path)
    expect(vi.mocked(openPdf).mock.calls.some(([path]) => path === entry.path)).toBe(false)
    expect(paneTabs(result, 0).tabs.some((tab) => tab.id === entry.path && tab.kind === 'markdown')).toBe(true)
  })

  it('문서 추가: 폴더로 복사를 고르면 txt 를 그 폴더로 복사한다(참조 등록은 없다)', async () => {
    vi.mocked(pickDocumentFile).mockResolvedValue('C:/External/memo.txt')
    vi.mocked(writeVaultTreeOrder).mockResolvedValue(undefined)
    fsMock.exists.mockResolvedValue(false)
    fsMock.copyFile.mockResolvedValue(undefined)
    fsMock.mkdir.mockResolvedValue(undefined)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await act(async () => { await result.current.addDocument({ kind: 'copy-another-folder', folderPath: 'HTTP' }) })
    expect(fsMock.exists).toHaveBeenCalledWith('C:/Vault/HTTP/memo.txt')
    expect(fsMock.copyFile).toHaveBeenCalledWith('C:/External/memo.txt', 'C:/Vault/HTTP/memo.txt')
    expect(attachMarkdownReference).not.toHaveBeenCalled()
  })

  it('문서 추가: 폴더에 같은 이름의 파일이 이미 있으면 덮어쓰지 않고 알린다', async () => {
    vi.mocked(pickDocumentFile).mockResolvedValue('C:/External/memo.txt')
    vi.mocked(writeVaultTreeOrder).mockResolvedValue(undefined)
    fsMock.exists.mockResolvedValue(true)
    fsMock.copyFile.mockClear()
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await act(async () => { await result.current.addDocument({ kind: 'copy-another-folder', folderPath: 'HTTP' }) })
    expect(fsMock.copyFile).not.toHaveBeenCalled()
    expect(attachMarkdownReference).not.toHaveBeenCalled()
    expect(result.current.error).toContain('memo.txt')
    expect(result.current.error).toContain('같은 이름')
  })

  it('문서 추가: 이미 Vault 안에 있는 파일을 고르면 참조로 또 올리지 않고 있는 항목을 연다(역슬래시·대소문자 무관)', async () => {
    const BS = String.fromCharCode(92)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    for (const picked of ['C:/Vault/HTTP/README.md', `c:${BS}VAULT${BS}http${BS}readme.MD`]) {
      vi.mocked(pickDocumentFile).mockResolvedValue(picked)
      await act(async () => { await result.current.addDocument({ kind: 'reference' }) })
      expect(attachMarkdownReference).not.toHaveBeenCalled()
      expect(paneTabs(result, 0).activeId).toBe('HTTP/README.md')
    }
  })

  it('가져오기에 하나만 실패하면 그 까닭을 보이고, 여럿이면 개수와 처음 까닭을 보인다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(attachMarkdownReference).mockRejectedValueOnce(new Error('파일이 너무 커서 열 수 없습니다. (20MB까지)'))
    await act(async () => { await result.current.importDroppedDocuments(['C:/External/huge.log']) })
    expect(result.current.error).toBe('「huge.log」 파일을 가져오지 못했습니다: 파일이 너무 커서 열 수 없습니다. (20MB까지)')
    vi.mocked(attachMarkdownReference).mockRejectedValue(new Error('읽기 실패'))
    await act(async () => { await result.current.importDroppedDocuments(['C:/External/a.txt', 'C:/External/b.txt']) })
    expect(result.current.error).toContain('실패 2개')
    expect(result.current.error).toContain('「a.txt」 읽기 실패')
  })

  it('열지 않은 Markdown 본문도 Vault 검색 레코드에 백그라운드로 넣는다', async () => {
    vi.mocked(readEagerSearchTexts).mockImplementation(async (vault, entries) => (
      Promise.all(entries.map(async (entry) => [entry.id, await readDocumentText(vault, entry.path)] as const))
    ))
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await waitFor(() => {
      const record = result.current.searchRecords.find((candidate) => candidate.path === 'HTTP/README.md')
      expect(record?.extractedText).toContain('content negotiation')
    })
    expect(readDocumentText).toHaveBeenCalledWith({ root: 'C:/Vault' }, 'HTTP/README.md')
  })

  it('해시가 일치하는 PDF 본문 캐시는 즉시 검색 레코드에 복원한다', async () => {
    vi.mocked(readVaultSearchTextCache).mockResolvedValue({
      version: 2,
      documents: {
        [goodEntry.docId]: {
          contentHash: goodEntry.sha256,
          pages: [{ page: 0, text: 'cached protocol capabilities' }],
          complete: true,
        },
      },
    })
    const { result } = renderHook(() => useVault())

    await waitFor(() => expect(result.current.initializing).toBe(false))
    await waitFor(() => {
      expect(result.current.searchRecords.find((record) => record.id === goodEntry.docId)?.extractedText)
        .toBe('cached protocol capabilities')
    })
    expect(pageTextOnly).not.toHaveBeenCalled()
  })

  it('캐시가 없는 PDF 본문은 백그라운드로 추출해 검색과 캐시에 반영한다', async () => {
    const { result } = renderHook(() => useVault())

    await waitFor(() => expect(result.current.initializing).toBe(false))
    await waitFor(() => {
      expect(result.current.searchRecords.find((record) => record.id === goodEntry.docId)?.extractedText)
        .toContain('HTTP indexed PDF page 10')
    })
    expect(pageTextOnly).toHaveBeenCalledTimes(goodEntry.pages)
    expect(result.current.searchIndexProgress).toEqual({ indexed: 2, total: 2 })
    expect(writeVaultSearchTextCache).toHaveBeenCalledWith(
      { root: 'C:/Vault' },
      expect.objectContaining({
        documents: expect.objectContaining({
          [goodEntry.docId]: expect.objectContaining({
            contentHash: goodEntry.sha256,
            pages: expect.arrayContaining([
              expect.objectContaining({ page: 9, text: expect.stringContaining('HTTP indexed PDF page 10') }),
            ]),
          }),
        }),
      }),
    )
  })

  it('스캔 PDF OCR이 실패한 빈 결과는 성공 캐시로 고정하지 않는다', async () => {
    vi.mocked(openPdf).mockResolvedValue({
      docId: goodEntry.docId,
      sha256: goodEntry.sha256,
      size: goodEntry.size,
      title: goodEntry.title,
      pageCount: 2,
      pageSizes: [[612, 792], [612, 792]],
      hasText: false,
    })
    vi.mocked(recognizePdfPageText).mockRejectedValue(new Error('OCR unavailable'))

    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await waitFor(() => expect(recognizePdfPageText).toHaveBeenCalled())

    expect(writeVaultSearchTextCache).not.toHaveBeenCalled()
  })

  it('파일 즐겨찾기와 마지막 연 시각을 검색 메타데이터에 저장한다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))

    act(() => result.current.setFileFavorite(goodEntry.docId, true))
    await act(async () => {
      await result.current.openDocument({
        docId: goodEntry.docId,
        title: goodEntry.title,
        pages: goodEntry.pages,
      })
    })

    await waitFor(() => {
      expect(result.current.searchRecords.find((record) => record.id === goodEntry.docId)).toMatchObject({
        favorite: true,
        lastOpenedAt: expect.any(String),
      })
    })
    await waitFor(() => expect(writeVaultMetadata).toHaveBeenCalled())
  })

  it('항목 이모지를 상태에 반영하고 메타데이터에 저장하며 지울 수 있다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(writeVaultMetadata).mockClear()

    act(() => result.current.setItemIcon(goodEntry.docId, '📕'))
    expect(result.current.itemIcons).toEqual({ [goodEntry.docId]: '📕' })
    await waitFor(() => expect(writeVaultMetadata).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ itemIcons: { [goodEntry.docId]: '📕' } }),
    ))

    act(() => result.current.setItemIcon(goodEntry.docId, null))
    expect(result.current.itemIcons).toEqual({})
  })

  it('「편집 허용」은 파일의 안정 id 로 적어 저장하고, 이름·위치가 바뀌어도 그대로 따라간다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    const readme = vi.mocked(useVaultWatcher).mock.lastCall?.[0].index.find((entry) => entry.path === 'HTTP/README.md')
    expect(readme).toBeDefined()
    expect(result.current.editableMarkdown.size).toBe(0)
    vi.mocked(writeVaultMetadata).mockClear()

    act(() => result.current.allowMarkdownEdit('HTTP/README.md'))
    expect([...result.current.editableMarkdown]).toEqual([readme!.id])
    await waitFor(() => expect(writeVaultMetadata).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ editableMarkdown: [readme!.id] }),
    ))
    // 같은 파일을 다시 허락해도 늘지 않는다
    act(() => result.current.allowMarkdownEdit(readme!.id))
    expect(result.current.editableMarkdown.size).toBe(1)
    // 이름을 바꿔도(같은 id) 허락은 그대로다
    vi.mocked(renameVaultEntry).mockResolvedValue({ ...readme!, path: 'HTTP/바뀐 이름.md', displayName: '바뀐 이름' })
    await act(async () => { await result.current.renameEntry(readme!.id, '바뀐 이름') })
    expect([...result.current.editableMarkdown]).toEqual([readme!.id])
  })

  it('저장된 허락은 Vault 를 다시 열면 그대로 읽는다', async () => {
    vi.mocked(readVaultMetadata).mockResolvedValue({ version: 1, markdownTheme: 'light', fileActivity: {}, itemIcons: {}, editableMarkdown: ['kept-id'] })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect([...result.current.editableMarkdown]).toEqual(['kept-id'])
  })

  it('「새 Markdown 만들기」로 만든 파일은 만들 때 고쳐도 되는 파일로 적힌다', async () => {
    vi.mocked(createMarkdownDocument).mockResolvedValue('HTTP/새 글.md')
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(readVaultIndex).mockResolvedValue({
      version: 1,
      entries: [{ id: 'created-md', kind: 'markdown', storage: 'vault', path: 'HTTP/새 글.md', displayName: '새 글', contentHash: '', size: 0, modifiedAt: null, addedAt: '2026-09-27T00:00:00.000Z', missing: false }],
    })
    vi.mocked(writeVaultMetadata).mockClear()
    await act(async () => { await result.current.createMarkdownAt('HTTP', '새 글') })
    expect(result.current.editableMarkdown.has('created-md')).toBe(true)
    await waitFor(() => expect(writeVaultMetadata).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ editableMarkdown: ['created-md'] }),
    ))
  })

  it('읽던 쪽은 화면 상태에 바로 반영하고 저장은 몰아서 한 번만 한다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(writeVaultMetadata).mockClear()
    vi.useFakeTimers()
    try {
      act(() => result.current.recordReadingPosition(goodEntry.docId, 5))
      act(() => result.current.recordReadingPosition(goodEntry.docId, 6))
      act(() => result.current.recordReadingPosition(goodEntry.docId, 7))
      expect(result.current.readingPositions[goodEntry.docId]).toBe(7)
      expect(writeVaultMetadata).not.toHaveBeenCalled()
      await act(async () => {
        vi.advanceTimersByTime(1500)
      })
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(writeVaultMetadata).toHaveBeenCalledTimes(1))
    expect(vi.mocked(writeVaultMetadata).mock.calls[0]?.[1].fileActivity[goodEntry.docId]?.lastPage).toBe(7)
  })

  it('설정 변경을 몰아서 한 번 읽고 한 번 쓰며, 결과는 하나씩 쓸 때와 같다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(writeVaultMetadata).mockClear()
    vi.mocked(readVaultMetadata).mockClear()

    act(() => {
      result.current.setItemIcon('a', '📕')
      result.current.setItemIcon('b', '📗')
      result.current.setItemIcon('a', null)
    })
    // 화면 상태는 바로 바뀌고 파일은 아직이다
    expect(result.current.itemIcons).toEqual({ b: '📗' })
    expect(writeVaultMetadata).not.toHaveBeenCalled()
    await waitFor(() => expect(writeVaultMetadata).toHaveBeenCalledTimes(1))
    expect(readVaultMetadata).toHaveBeenCalledTimes(1)
    expect(vi.mocked(writeVaultMetadata).mock.calls[0]?.[1].itemIcons).toEqual({ b: '📗' })
  })

  it('늦춰 둔 설정 변경은 창을 닫는 길(flushSession)에서 바로 쓴다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(writeVaultMetadata).mockClear()

    act(() => result.current.setItemIcon('a', '📕'))
    expect(writeVaultMetadata).not.toHaveBeenCalled()
    await act(async () => { await result.current.flushSession() })
    expect(writeVaultMetadata).toHaveBeenCalledTimes(1)
  })

  it('PDF 색인 중 검색 본문 캐시를 문서마다 쓰지 않고, 끝나면 마지막 상태까지 쓴다', async () => {
    const clone = (n: number) => ({ ...goodEntry, docId: `bulkbulkbul${n}`, path: `C:/Specs/bulk${n}.pdf`, sha256: String(n).repeat(64), pages: 1, title: `Bulk ${n}` })
    const bulk = [1, 2, 3, 4, 5].map(clone)
    vi.mocked(readLibrary).mockResolvedValue([...bulk])
    vi.mocked(readVaultIndex).mockResolvedValue({
      version: 1,
      entries: bulk.map((entry) => ({
        id: entry.docId, kind: 'pdf', storage: 'reference', path: entry.path, displayName: entry.title,
        contentHash: entry.sha256, size: entry.size, modifiedAt: null, addedAt: entry.addedAt, missing: false,
      })),
    })
    vi.mocked(openPdf).mockImplementation(async (path) => {
      const entry = bulk.find((candidate) => candidate.path === path) ?? bulk[0]!
      return { docId: entry.docId, sha256: entry.sha256, size: entry.size, title: entry.title, pageCount: 1, pageSizes: [[612, 792]], hasText: true }
    })
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    await waitFor(() => expect(result.current.searchIndexProgress).toEqual({ indexed: 5, total: 5 }))
    await waitFor(() => {
      const last = vi.mocked(writeVaultSearchTextCache).mock.calls.at(-1)?.[1]
      expect(Object.keys(last?.documents ?? {}).sort()).toEqual(bulk.map((entry) => entry.docId).sort())
    })
    // 처음 한 번 뒤로는 몰아 쓴다: 5문서에 5번 쓰지 않는다
    expect(vi.mocked(writeVaultSearchTextCache).mock.calls.length).toBeLessThan(5)
    // 사람이 연 것이 아니므로 암호 PDF 여도 묻지 않는다
    const calls = vi.mocked(openPdf).mock.calls.filter(([path]) => path.includes('/bulk'))
    expect(calls).toHaveLength(5)
    for (const call of calls) expect(call[2]).toEqual({ askPassword: false })
  })

  it('저장된 검색 본문은 Vault 가 열린 뒤 읽어 검색 기록에 얹는다', async () => {
    type Cache = Awaited<ReturnType<typeof readVaultSearchTextCache>>
    let finish: (cache: Cache) => void = () => undefined
    vi.mocked(readVaultSearchTextCache).mockReturnValue(new Promise<Cache>((resolve) => { finish = resolve }))
    const { result } = renderHook(() => useVault())
    // 본문 캐시가 아직 안 와도 Vault 는 열린다
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(result.current.vault).toEqual({ root: 'C:/Vault' })
    expect(result.current.searchRecords.find((record) => record.id === goodEntry.docId)?.extractedText).toBe('')
    await act(async () => {
      finish({ version: 2, documents: { [goodEntry.docId]: { contentHash: goodEntry.sha256, pages: [{ page: 0, text: 'late cached text' }], complete: true } } })
    })
    await waitFor(() => expect(result.current.searchRecords.find((record) => record.id === goodEntry.docId)?.extractedText).toBe('late cached text'))
    expect(pageTextOnly).not.toHaveBeenCalled()
  })

  it('Markdown 파일을 Vault에 만들고 트리를 다시 읽는다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(createMarkdownFile).mockResolvedValue('주석/논문 주석.md')
    vi.mocked(listVaultTree).mockClear()

    let saved = ''
    await act(async () => {
      saved = await result.current.saveMarkdownFile('주석', '논문 주석', '# 내용')
    })
    expect(saved).toBe('주석/논문 주석.md')
    expect(createMarkdownFile).toHaveBeenCalledWith(expect.objectContaining({ root: expect.any(String) }), '주석', '논문 주석', '# 내용')
    expect(listVaultTree).toHaveBeenCalled()
  })

  it('파일 관리 작업을 stable id로 실행하고 Vault 트리를 다시 읽는다', async () => {
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    vi.mocked(listVaultTree).mockClear()

    await act(async () => {
      await result.current.createFolder('HTTP', 'Protocol')
      await result.current.moveEntry(goodEntry.docId, 'Archive')
      await result.current.duplicateEntry(goodEntry.docId, 'Copies')
      await result.current.convertEntryToCopy(goodEntry.docId, 'Imported')
    })

    expect(createVaultFolder).toHaveBeenCalledWith({ root: 'C:/Vault' }, 'HTTP', 'Protocol')
    expect(moveVaultEntry).toHaveBeenCalledWith({ root: 'C:/Vault' }, goodEntry.docId, 'Archive')
    expect(duplicateVaultEntry).toHaveBeenCalledWith({ root: 'C:/Vault' }, goodEntry.docId, 'Copies')
    expect(convertReferenceToCopy).toHaveBeenCalledWith({ root: 'C:/Vault' }, goodEntry.docId, 'Imported')
    expect(listVaultTree).toHaveBeenCalledTimes(4)
    await expect(result.current.copyEntryPath(goodEntry.docId)).resolves.toBe('C:/Specs/good.pdf')
  })
})

describe('useVault — 칸 나누기 트리 복원', () => {
  beforeEach(() => {
    localStorage.clear()
    setWindowModeForTest(null)
    vi.mocked(readSession).mockReset()
  })

  const baseSession = {
    pdfTabIds: [] as string[],
    noteTabIds: [] as string[],
    memoNoteTabIds: ['노트/A.iwnote', '노트/B.iwnote', '노트/C.iwnote'],
    activePdfTabId: null,
    activeNoteTabId: null,
    sidebarCollapsed: false,
    sidebarPx: 280,
    leftFrac: 0.5,
  }

  it('새 세션(layout·paneState)은 트리·칸 id·칸마다 탭·색을 그대로 되살린다', async () => {
    const layout = { kind: 'split', id: 's1', dir: 'v', ratio: 0.3, a: { kind: 'pane', paneId: 'top' }, b: { kind: 'split', id: 's2', dir: 'h', ratio: 0.6, a: { kind: 'pane', paneId: 'bl' }, b: { kind: 'pane', paneId: 'br' } } }
    vi.mocked(readSession).mockResolvedValue({
      ...baseSession,
      layout,
      paneState: {
        top: { tabIds: ['노트/A.iwnote'], activeId: '노트/A.iwnote', channel: 'green' },
        bl: { tabIds: ['노트/B.iwnote'], activeId: '노트/B.iwnote', channel: null },
        br: { tabIds: ['노트/C.iwnote'], activeId: '노트/C.iwnote', channel: 'orange' },
      },
    } as never)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(result.current.paneLayout).toEqual(layout)
    expect(paneIds(result)).toEqual(['top', 'bl', 'br'])
    expect(result.current.panes.top!.tabs[0]!.id).toBe('노트/A.iwnote')
    expect(result.current.panes.bl!.tabs[0]!.id).toBe('노트/B.iwnote')
    expect(result.current.channels).toEqual({ top: 'green', bl: null, br: 'orange' })
  })

  it('예전 배치 id 가 cols3 이고 세션에 칸 이름별 탭이 있으면 같은 모양의 트리로 옮겨 칸마다 되살린다', async () => {
    localStorage.setItem('iwae:pane-layout:v1', 'cols3')
    vi.mocked(readSession).mockResolvedValue({
      ...baseSession,
      panes: { left: ['노트/A.iwnote'], right: ['노트/B.iwnote'], third: ['노트/C.iwnote'], activeLeft: '노트/A.iwnote', activeRight: '노트/B.iwnote', activeThird: '노트/C.iwnote' },
    } as never)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(shapeOf(result.current.paneLayout)).toBe('h(P,h(P,P))')
    expect([0, 1, 2].map((index) => paneTabs(result, index).tabs[0]!.id)).toEqual(['노트/A.iwnote', '노트/B.iwnote', '노트/C.iwnote'])
  })

  it('배치 id 가 없으면 한 칸이고, 모든 탭이 그 칸에 모인다', async () => {
    vi.mocked(readSession).mockResolvedValue({ ...baseSession, panes: { left: ['노트/A.iwnote'], right: ['노트/B.iwnote'], activeLeft: '노트/A.iwnote', activeRight: '노트/B.iwnote' } } as never)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(shapeOf(result.current.paneLayout)).toBe('P')
    // 칸 이름에 적히지 않은 노트(C)도 같은 칸에 모인다
    expect(paneTabs(result, 0).tabs.map((tab) => tab.id)).toEqual(['노트/A.iwnote', '노트/B.iwnote', '노트/C.iwnote'])
  })

  it('떼어 낸 창은 저장된 배치와 상관없이 한 칸이다', async () => {
    setWindowModeForTest({ role: 'detached', docId: goodEntry.docId, page: 1, zoom: null, vaultRoot: null })
    localStorage.setItem('iwae:pane-layout:v1', 'grid4')
    vi.mocked(readSession).mockResolvedValue({ ...baseSession, layout: { kind: 'split', id: 's', dir: 'h', ratio: 0.5, a: { kind: 'pane', paneId: 'a' }, b: { kind: 'pane', paneId: 'b' } }, paneState: {} } as never)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    expect(shapeOf(result.current.paneLayout)).toBe('P')
    setWindowModeForTest(null)
  })

  it('openInPane 은 없어진 칸을 가리키면 첫 칸에 연다', async () => {
    vi.mocked(readSession).mockResolvedValue({ ...baseSession, memoNoteTabIds: [] } as never)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    act(() => result.current.openInPane({ id: 'x', title: 'x', kind: 'memoNote' }, 'gone'))
    expect(paneTabs(result, 0).tabs.map((tab) => tab.id)).toEqual(['x'])
    expect(result.current.panes.gone).toBeUndefined()
  })

  it('칸 상태를 바꾸면 트리·칸 상태·색이 함께 세션에 저장된다', async () => {
    vi.mocked(readSession).mockResolvedValue({ ...baseSession, memoNoteTabIds: [] } as never)
    vi.mocked(writeSession).mockReset()
    vi.mocked(writeSession).mockResolvedValue(undefined)
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    act(() => result.current.setPaneLayout((root) => ({ kind: 'split', id: 'sx', dir: 'h', ratio: 0.4, a: root, b: { kind: 'pane', paneId: 'newer' } })))
    act(() => result.current.setPanes((current) => ({ ...current, newer: { tabs: [], activeId: null } })))
    await waitFor(() => expect(vi.mocked(writeSession)).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ layout: expect.objectContaining({ kind: 'split', ratio: 0.4 }), paneState: expect.objectContaining({ newer: expect.anything() }) }),
    ))
  })
})

describe('useVault — 못 읽은 Markdown', () => {
  it('읽지 못하면 탭을 만들지 않고 onFailed 를 부른다', async () => {
    // 앞 시험이 남긴 검색 글 미리 읽기 흉내가 아래의 실패를 받지 않게 비운다
    vi.mocked(readEagerSearchTexts).mockResolvedValue([])
    vi.mocked(readDocumentText).mockRejectedValue(new Error('문서 파일을 찾을 수 없습니다.'))
    const { result } = renderHook(() => useVault())
    await waitFor(() => expect(result.current.initializing).toBe(false))
    const failed = vi.fn()
    await act(async () => {
      await result.current.openMarkdown({ id: 'markdown:gone.md', kind: 'markdown', name: 'gone', path: 'gone.md', storage: 'vault', indexId: 'gone.md' }, false, failed)
    })
    expect(failed).toHaveBeenCalledOnce()
  })
})
