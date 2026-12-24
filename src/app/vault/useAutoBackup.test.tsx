// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AUTO_BACKUP, readAutoBackup, writeAutoBackup } from '../../core/autoBackup'

let resolveBackup: ((value: unknown) => void) | null = null
vi.mock('../../bridge/vaultBackup', () => ({
  backupAuto: vi.fn(() => new Promise((resolve) => { resolveBackup = resolve })),
  formatBytes: (n: number) => `${n} B`,
  skippedNames: (names: string[]) => names.join(', '),
}))
vi.mock('../actionFeedback', () => ({ announceAction: vi.fn() }))

import { backupAuto } from '../../bridge/vaultBackup'
import { useAutoBackup } from './useAutoBackup'
import { announceAction } from '../actionFeedback'

describe('useAutoBackup', () => {
  beforeEach(() => { localStorage.clear() })

  it('백업 중 Vault 를 바꿔도 끝난 쪽의 설정이 새 Vault 에 보이지 않는다', async () => {
    writeAutoBackup('C:/VaultA', { ...DEFAULT_AUTO_BACKUP, folder: 'D:/backupA', keep: 20, everyDays: 1 })
    writeAutoBackup('C:/VaultB', { ...DEFAULT_AUTO_BACKUP, folder: 'D:/backupB', keep: 3, everyDays: 30, enabled: false })
    const { result, rerender } = renderHook(({ root }) => useAutoBackup(root), { initialProps: { root: 'C:/VaultA' as string | null } })
    await act(async () => { void result.current.runNow() })
    rerender({ root: 'C:/VaultB' })
    await act(async () => { resolveBackup?.({ backup: { archiveBytes: 10 }, removed: [] }) })
    expect(result.current.settings?.folder).toBe('D:/backupB')
    act(() => { result.current.update({ includeIndex: true }) })
    expect(readAutoBackup('C:/VaultB')).toMatchObject({ folder: 'D:/backupB', enabled: false, includeIndex: true })
    // A 의 기록은 A 에 남는다
    expect(readAutoBackup('C:/VaultA').lastAt).not.toBeNull()
    expect(readAutoBackup('C:/VaultB').lastAt).toBeNull()
  })

  it('다른 백업이 도는 중에 직접 누르면 그렇다고 알린다', async () => {
    writeAutoBackup('C:/VaultA', { ...DEFAULT_AUTO_BACKUP, folder: 'D:/backupA' })
    vi.mocked(backupAuto).mockRejectedValueOnce(new Error('다른 백업이 진행 중입니다'))
    const { result } = renderHook(() => useAutoBackup('C:/VaultA'))
    await act(async () => { await result.current.runNow() })
    expect(announceAction).toHaveBeenLastCalledWith(expect.stringContaining('다른 백업이나 복원이 진행 중'))
  })

  it('빠진 파일이 있으면 알린다', async () => {
    writeAutoBackup('C:/VaultA', { ...DEFAULT_AUTO_BACKUP, folder: 'D:/backupA' })
    const { result } = renderHook(() => useAutoBackup('C:/VaultA'))
    await act(async () => { void result.current.runNow() })
    await act(async () => { resolveBackup?.({ backup: { archiveBytes: 10, skipped: ['locked.md'] }, removed: [] }) })
    expect(announceAction).toHaveBeenLastCalledWith(expect.stringContaining('locked.md'))
  })
})
