import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText } from '../../core/errorText'
import {
  loadUpdatePreferences,
  saveUpdatePreferences,
  shouldNotifyUpdate,
  type UpdatePreferences,
  type UpdatePreferencesStorage,
} from '../../core/updatePreferences'
import {
  updaterClient,
  type UpdatePackage,
  type UpdateProgress,
  type UpdaterClient,
} from '../../bridge/updater'

export type UpdaterStatus = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'

interface UseUpdaterInput {
  readonly client?: UpdaterClient
  readonly storage?: UpdatePreferencesStorage
  readonly autoStart?: boolean
  /** false 면 사용자가 취소한 것: 설치하지 않고 「준비됨」으로 돌아간다 */
  readonly flushBeforeInstall: () => Promise<void | boolean>
}

export interface UseUpdaterResult {
  readonly status: UpdaterStatus
  readonly update: UpdatePackage | null
  readonly preferences: UpdatePreferences
  readonly progress: UpdateProgress
  readonly error: string | null
  readonly checkNow: () => Promise<void>
  readonly download: () => Promise<void>
  readonly install: () => Promise<void>
  readonly dismiss: () => void
  readonly suppressCurrentVersion: () => void
  readonly updatePreferences: (patch: Partial<Pick<UpdatePreferences, 'autoCheck' | 'autoDownload'>>) => void
  readonly clearSuppressedVersion: () => void
}

/** 켜 둔 앱에서 자동 확인을 되풀이하는 간격(6시간) */
export const UPDATE_RECHECK_MS = 6 * 60 * 60 * 1000
const EMPTY_PROGRESS: UpdateProgress = { downloaded: 0, total: null }

export function useUpdater({
  client = updaterClient,
  storage,
  autoStart = true,
  flushBeforeInstall,
}: UseUpdaterInput): UseUpdaterResult {
  const storageRef = useRef(storage)
  const [preferences, setPreferences] = useState(() => loadUpdatePreferences(storage))
  const [status, setStatusState] = useState<UpdaterStatus>('idle')
  const statusRef = useRef<UpdaterStatus>('idle')
  const setStatus = useCallback((next: UpdaterStatus) => {
    statusRef.current = next
    setStatusState(next)
  }, [])
  /** 지금 화면에 보이는 패키지. 늦게 끝난 내려받기가 다른 패키지를 「준비됨」으로 만들지 않게 한다 */
  const targetRef = useRef<UpdatePackage | null>(null)
  const [update, setUpdate] = useState<UpdatePackage | null>(null)
  const [progress, setProgress] = useState<UpdateProgress>(EMPTY_PROGRESS)
  const [error, setError] = useState<string | null>(null)

  const preferencesRef = useRef(preferences)
  const persistPreferences = useCallback((next: UpdatePreferences) => {
    preferencesRef.current = next
    setPreferences(next)
    saveUpdatePreferences(next, storageRef.current)
  }, [])

  const performDownload = useCallback(async (target: UpdatePackage) => {
    targetRef.current = target
    setStatus('downloading')
    setError(null)
    setProgress(EMPTY_PROGRESS)
    try {
      await target.download(setProgress)
      if (targetRef.current === target) setStatus('ready')
    } catch (cause) {
      if (targetRef.current !== target) return
      setError(errorText(cause))
      setStatus('available')
    }
  }, [])

  const runCheck = useCallback(async (automatic: boolean) => {
    // 받는 중이거나 받아 둔 패키지가 있으면 확인하지 않는다(새 객체로 바꾸면 받은 것이 버려진다)
    const busy = statusRef.current
    if (busy === 'downloading' || busy === 'ready' || busy === 'installing') return
    setStatus('checking')
    setError(null)
    try {
      const target = await client.check()
      // 확인하는 사이에 사용자가 바꾼 설정(자동 확인 끄기 등)을 덮어쓰지 않도록 최신 값을 쓴다
      const checkedPreferences: UpdatePreferences = {
        ...preferencesRef.current,
        lastCheckedAt: new Date().toISOString(),
      }
      persistPreferences(checkedPreferences)
      // 「다시 표시 안 함」은 자동 알림만 숨긴다
      if (target === null || (automatic && !shouldNotifyUpdate(checkedPreferences, target.version))) {
        setUpdate(null)
        setStatus('current')
        return
      }
      targetRef.current = target
      setUpdate(target)
      setStatus('available')
      if (checkedPreferences.autoDownload) await performDownload(target)
    } catch (cause) {
      setError(errorText(cause))
      setStatus('error')
    }
  }, [client, performDownload, persistPreferences])
  const checkNow = useCallback(() => runCheck(false), [runCheck])

  const latestRef = useRef({ runCheck, status, preferences })
  latestRef.current = { runCheck, status, preferences }

  useEffect(() => {
    if (!autoStart || !preferences.autoCheck) return
    void runCheck(true)
  }, [autoStart]) // 최초 실행에서 한 번만 확인한다.

  // 앱을 켜 둔 채 새 버전이 나와도 알 수 있게 주기적으로, 그리고 창으로 돌아올 때 다시 확인한다.
  useEffect(() => {
    if (!autoStart || !preferences.autoCheck) return undefined
    const recheck = (onlyIfStale: boolean) => {
      const { runCheck: run, status: current, preferences: prefs } = latestRef.current
      if (current !== 'idle' && current !== 'current' && current !== 'error') return
      if (onlyIfStale) {
        const last = prefs.lastCheckedAt === null ? Number.NaN : Date.parse(prefs.lastCheckedAt)
        if (Number.isFinite(last) && Date.now() - last < UPDATE_RECHECK_MS) return
      }
      void run(true)
    }
    const timer = window.setInterval(() => recheck(false), UPDATE_RECHECK_MS)
    const onFocus = () => recheck(true)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [autoStart, preferences.autoCheck])

  const download = useCallback(async () => {
    if (update === null || status === 'downloading') return
    await performDownload(update)
  }, [performDownload, status, update])

  const install = useCallback(async () => {
    if (update === null || status !== 'ready') return
    setStatus('installing')
    setError(null)
    try {
      if (await flushBeforeInstall() === false) {
        setStatus('ready')
        return
      }
      await update.installAndRelaunch()
    } catch (cause) {
      setError(errorText(cause))
      setStatus('ready')
    }
  }, [flushBeforeInstall, status, update])

  const dismiss = useCallback(() => {
    setStatus('idle')
    setUpdate(null)
    setError(null)
  }, [])

  const suppressCurrentVersion = useCallback(() => {
    if (update === null) return
    persistPreferences({ ...preferences, suppressedVersion: update.version })
    void update.close()
    dismiss()
  }, [dismiss, persistPreferences, preferences, update])

  const updatePreferences = useCallback((patch: Partial<Pick<UpdatePreferences, 'autoCheck' | 'autoDownload'>>) => {
    persistPreferences({ ...preferences, ...patch })
  }, [persistPreferences, preferences])

  const clearSuppressedVersion = useCallback(() => {
    persistPreferences({ ...preferences, suppressedVersion: null })
  }, [persistPreferences, preferences])

  return {
    status,
    update,
    preferences,
    progress,
    error,
    checkNow,
    download,
    install,
    dismiss,
    suppressCurrentVersion,
    updatePreferences,
    clearSuppressedVersion,
  }
}
