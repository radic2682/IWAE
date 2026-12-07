// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useVaultWatcher } from './useVaultWatcher'

const watch = vi.hoisted(() => vi.fn())
const unwatch = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/plugin-fs', () => ({ watch }))
vi.mock('../../bridge/window', () => ({ isDesktop: () => true }))

const entry = {
  id: 'note-1', kind: 'canvas' as const, storage: 'vault' as const, path: 'Notes/a.canvas', displayName: 'A',
  contentHash: null, size: null, modifiedAt: null, addedAt: '2026-09-27T00:00:00.000Z', missing: false,
}

describe('useVaultWatcher', () => {
  beforeEach(() => {
    watch.mockReset()
    unwatch.mockReset()
    watch.mockResolvedValue(unwatch)
  })

  it('watches recursively, reloads clean files, and unwatches on cleanup', async () => {
    const onReload = vi.fn()
    const onConflict = vi.fn()
    const onReindex = vi.fn()
    const view = renderHook(() => useVaultWatcher({
      vaultPath: 'C:/Vault',
      index: [entry],
      dirtyIds: new Set<string>(),
      onReload,
      onConflict,
      onReindex,
    }))
    await waitFor(() => expect(watch).toHaveBeenCalledOnce())
    expect(watch).toHaveBeenCalledWith('C:/Vault', expect.any(Function), { recursive: true, delayMs: 150 })

    const callback = watch.mock.calls[0]?.[1] as (event: { paths: string[] }) => void
    act(() => callback({ paths: ['C:/Vault/Notes/a.canvas'] }))

    await waitFor(() => expect(onReload).toHaveBeenCalledWith('note-1'))
    expect(onConflict).not.toHaveBeenCalled()
    view.unmount()
    await waitFor(() => expect(unwatch).toHaveBeenCalledOnce())
  })

  it('reports a conflict instead of reloading a dirty file', async () => {
    const onReload = vi.fn()
    const onConflict = vi.fn()
    const view = renderHook(() => useVaultWatcher({
      vaultPath: 'C:/Vault',
      index: [entry],
      dirtyIds: new Set(['note-1']),
      onReload,
      onConflict,
      onReindex: vi.fn(),
    }))
    await waitFor(() => expect(watch).toHaveBeenCalledOnce())

    const callback = watch.mock.calls[0]?.[1] as (event: { paths: string[] }) => void
    act(() => callback({ paths: ['C:/Vault/Notes/a.canvas'] }))

    await waitFor(() => expect(onConflict).toHaveBeenCalledWith('note-1'))
    expect(onReload).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps the OS watch when the dirty set or index changes, and still sees the latest dirty set', async () => {
    const onConflict = vi.fn()
    const base = { vaultPath: 'C:/Vault', onReload: vi.fn(), onConflict, onReindex: vi.fn() }
    const view = renderHook((p: { dirtyIds: ReadonlySet<string> }) => useVaultWatcher({ ...base, index: [entry], dirtyIds: p.dirtyIds }), {
      initialProps: { dirtyIds: new Set<string>() },
    })
    await waitFor(() => expect(watch).toHaveBeenCalledOnce())
    for (let i = 0; i < 5; i += 1) view.rerender({ dirtyIds: new Set(['note-1']) })
    await act(async () => { await Promise.resolve() })
    expect(watch).toHaveBeenCalledOnce()
    expect(unwatch).not.toHaveBeenCalled()
    const callback = watch.mock.calls[0]?.[1] as (event: { paths: string[] }) => void
    act(() => callback({ paths: ['C:/Vault/Notes/a.canvas'] }))
    await waitFor(() => expect(onConflict).toHaveBeenCalledWith('note-1'))
    view.unmount()
  })

  it('연달아 오는 이벤트는 모아서 한 번에 처리하고 같은 파일은 한 번만 다시 읽는다', async () => {
    const onReload = vi.fn()
    const onReindex = vi.fn()
    const view = renderHook(() => useVaultWatcher({
      vaultPath: 'C:/Vault', index: [entry], dirtyIds: new Set<string>(), onReload, onConflict: vi.fn(), onReindex,
    }))
    await waitFor(() => expect(watch).toHaveBeenCalledOnce())
    const callback = watch.mock.calls[0]?.[1] as (event: { paths: string[] }) => void
    act(() => {
      for (let i = 0; i < 20; i += 1) callback({ paths: ['C:/Vault/Notes/a.canvas'] })
      callback({ paths: ['C:/Vault/Notes/new.pdf'] })
    })
    expect(onReload).not.toHaveBeenCalled()
    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1))
    expect(onReindex).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('정리하면 모아 둔 이벤트를 버린다', async () => {
    const onReload = vi.fn()
    const view = renderHook(() => useVaultWatcher({
      vaultPath: 'C:/Vault', index: [entry], dirtyIds: new Set<string>(), onReload, onConflict: vi.fn(), onReindex: vi.fn(),
    }))
    await waitFor(() => expect(watch).toHaveBeenCalledOnce())
    const callback = watch.mock.calls[0]?.[1] as (event: { paths: string[] }) => void
    act(() => callback({ paths: ['C:/Vault/Notes/a.canvas'] }))
    view.unmount()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(onReload).not.toHaveBeenCalled()
  })
})
