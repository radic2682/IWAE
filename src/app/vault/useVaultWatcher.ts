import { useEffect, useRef } from 'react'
import { isDesktop } from '../../bridge/window'
import type { VaultIndexEntry } from '../../core/vaultIndex'
import { classifyVaultEvents, type VaultWatchEvent } from '../../core/vaultWatch'

interface UseVaultWatcherOptions {
  vaultPath: string | null
  index: readonly VaultIndexEntry[]
  dirtyIds: ReadonlySet<string>
  onReload(id: string): void
  onConflict(id: string): void
  onReindex(): void
}

/** 연달아 오는 이벤트를 이만큼 모아 한 번에 처리한다(복사·동기화 때 수백 개가 쏟아진다) */
const EVENT_BATCH_MS = 150
/** 끝없이 이어져도 이만큼이 지나면 처리한다 */
const EVENT_BATCH_MAX_MS = 1000

export function useVaultWatcher({
  vaultPath,
  index,
  dirtyIds,
  onReload,
  onConflict,
  onReindex,
}: UseVaultWatcherOptions): void {
  const callbacksRef = useRef({ onReload, onConflict, onReindex })
  callbacksRef.current = { onReload, onConflict, onReindex }
  // 색인·수정 중 목록이 바뀔 때마다 OS 감시를 다시 만들면 그 사이 알림을 놓친다. 최신 값만 ref 로 읽는다
  const stateRef = useRef({ index, dirtyIds })
  stateRef.current = { index, dirtyIds }

  useEffect(() => {
    if (vaultPath === null || !isDesktop()) return
    let disposed = false
    let unwatch: (() => void) | null = null
    // 이벤트마다 색인 표를 새로 만들지 않도록 모았다가 한 번에 분류한다. 같은 파일의 다시 읽기도 한 번으로 묶인다(분류가 id 를 겹치지 않게 모은다)
    let buffered: VaultWatchEvent[] = []
    let timer: ReturnType<typeof setTimeout> | null = null
    let firstAt = 0

    const process = () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      firstAt = 0
      if (disposed || buffered.length === 0) return
      const events = buffered
      buffered = []
      const result = classifyVaultEvents(events, stateRef.current.index, stateRef.current.dirtyIds, vaultPath)
      for (const id of result.reloadIds) callbacksRef.current.onReload(id)
      for (const id of result.conflictIds) callbacksRef.current.onConflict(id)
      if (result.shouldReindex) callbacksRef.current.onReindex()
    }

    void import('@tauri-apps/plugin-fs').then(async ({ watch }) => {
      const stop = await watch(vaultPath, (event) => {
        buffered.push(event as VaultWatchEvent)
        const now = Date.now()
        if (firstAt === 0) firstAt = now
        if (timer !== null) clearTimeout(timer)
        timer = setTimeout(process, Math.max(0, Math.min(EVENT_BATCH_MS, EVENT_BATCH_MAX_MS - (now - firstAt))))
      }, { recursive: true, delayMs: 150 })
      if (disposed) stop()
      else unwatch = stop
    })

    return () => {
      disposed = true
      if (timer !== null) clearTimeout(timer)
      buffered = []
      unwatch?.()
    }
  }, [vaultPath])
}

