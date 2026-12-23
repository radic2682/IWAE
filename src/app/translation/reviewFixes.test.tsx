// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TranslationProvider } from '../../core/translation'
import { TRANSLATION_SETTINGS_KEY } from '../../core/translationSettings'
import { translateWithCacheUsing, useTranslationCacheBridge } from './translationCacheStore'
import { useTranslation } from './useTranslation'

const disk = vi.hoisted(() => ({ write: vi.fn(async (_vault: unknown, _entries: readonly unknown[]) => undefined) }))
vi.mock('../../bridge/vault', async () => ({
  ...(await vi.importActual<object>('../../bridge/vault')),
  readTranslationCache: async () => [],
  writeTranslationCache: disk.write,
  subscribeVaultFile: () => () => undefined,
}))

const saved = (patch: object = {}) => JSON.stringify({ executionMode: 'auto', mode: 'custom', customModel: 'm', targetLanguage: 'ko', ...patch })
function storageWith(value: string) {
  const values = new Map([[TRANSLATION_SETTINGS_KEY, value]])
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, next: string) => { values.set(key, next) } }
}
function fakeProvider(translate: TranslationProvider['translate']): TranslationProvider {
  return {
    status: async () => ({ available: true, version: '1', deviceKey: 'd' }),
    listModels: async () => [],
    translate,
  } as unknown as TranslationProvider
}
const result = (text: string) => ({ translatedText: text, model: 'm', elapsedMs: 1 })

describe('useTranslation', () => {
  it('다른 창이 바꾼 설정을 읽고, 바꾼 칸만 저장값에 얹는다', async () => {
    const storage = storageWith(saved())
    const provider = fakeProvider(async () => result('x'))
    const { result: hook } = renderHook(() => useTranslation({ provider, storage }))
    storage.values.set(TRANSLATION_SETTINGS_KEY, saved({ enabled: false }))
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: TRANSLATION_SETTINGS_KEY })) })
    expect(hook.current.settings.enabled).toBe(false)
    storage.values.set(TRANSLATION_SETTINGS_KEY, saved({ enabled: false, customModel: 'other' }))
    act(() => hook.current.updateSettings({ targetLanguage: 'en' }))
    expect(JSON.parse(storage.values.get(TRANSLATION_SETTINGS_KEY)!)).toMatchObject({ enabled: false, customModel: 'other', targetLanguage: 'en' })
  })

  it('앞 요청이 도는 동안의 요청은 줄을 세운다', async () => {
    let release = () => undefined as void
    const translate = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(result('하나')) }))
      .mockImplementation(async () => result('둘'))
    const provider = fakeProvider(translate)
    const storage = storageWith(saved())
    const { result: hook } = renderHook(() => useTranslation({ provider, storage }))
    await waitFor(() => expect(hook.current.selectedModel).toBe('m'))
    let first!: Promise<unknown>
    let second!: Promise<unknown>
    act(() => { first = hook.current.translate('a'); second = hook.current.translate('b') })
    expect(translate).toHaveBeenCalledTimes(1)
    await act(async () => { release(); await first; await second })
    expect(await first).toMatchObject({ translatedText: '하나' })
    expect(await second).toMatchObject({ translatedText: '둘' })
    expect(hook.current.isTranslating).toBe(false)
  })
})

describe('번역 기록', () => {
  it('Vault 를 바꾼 뒤 온 결과는 새 Vault 에 남기지 않고, 미뤄 둔 저장은 옛 목록을 쓴다', async () => {
    vi.useFakeTimers()
    disk.write.mockClear()
    const a = { root: 'a' } as never
    const b = { root: 'b' } as never
    const fn = async (text: string) => ({ text: `번역 ${text}` })
    const { rerender } = renderHook(({ vault }) => useTranslationCacheBridge(vault, fn, 'ko', 'p'), { initialProps: { vault: a } })
    await act(async () => { await translateWithCacheUsing(fn, 'one') })
    let release = () => undefined as void
    let late!: Promise<unknown>
    act(() => { late = translateWithCacheUsing(() => new Promise((resolve) => { release = () => resolve({ text: '늦은' }) }), 'two') })
    rerender({ vault: b })
    await act(async () => { release(); await late; await vi.advanceTimersByTimeAsync(700) })
    expect(disk.write).toHaveBeenCalledTimes(1)
    expect(disk.write.mock.calls[0]![0]).toBe(a)
    expect(disk.write.mock.calls[0]![1]).toMatchObject([{ source: 'one' }])
    vi.useRealTimers()
  })
})
