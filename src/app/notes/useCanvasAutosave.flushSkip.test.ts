// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushCanvasSaves, registerSaveFlusher } from './useCanvasAutosave'

let release: (() => void)[] = []
afterEach(() => { release.forEach((stop) => stop()); release = [] })

describe('flushCanvasSaves skip', () => {
  it('건너뛰라고 한 저장의 실패는 막지 않고, 나머지는 그대로 저장한다', async () => {
    const other = vi.fn().mockResolvedValue(undefined)
    release = [
      registerSaveFlusher('markdown-edit', () => Promise.reject(new Error('conflict'))),
      registerSaveFlusher('other', other),
    ]
    await expect(flushCanvasSaves()).rejects.toThrow('conflict')
    other.mockClear()
    await expect(flushCanvasSaves(undefined, { skip: ['markdown-edit'] })).resolves.toBeUndefined()
    expect(other).toHaveBeenCalledTimes(1)
  })
})
