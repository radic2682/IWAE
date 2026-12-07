// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWriteBehind, flushAllWriteBehind } from './writeBehind'

describe('writeBehind', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('몰아서 마지막 값 하나만 쓴다', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 400, maxWaitMs: 2000 })
    writer.push(1)
    writer.push(2)
    writer.push(3)
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(399)
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith(3)
    await writer.dispose()
  })

  it('계속 push 가 와도 maxWait 안에는 쓴다', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 400, maxWaitMs: 1000 })
    for (let i = 0; i < 10; i += 1) {
      writer.push(i)
      await vi.advanceTimersByTimeAsync(300)
    }
    expect(write).toHaveBeenCalled()
    await writer.dispose()
  })

  it('flush 는 기다리는 값을 바로 쓰고 끝나길 기다린다', async () => {
    let done = false
    const write = vi.fn(async () => { await Promise.resolve(); done = true })
    const writer = createWriteBehind<string>(write, { delayMs: 5000, maxWaitMs: 5000 })
    writer.push('a')
    expect(writer.pending).toBe(true)
    await writer.flush()
    expect(write).toHaveBeenCalledWith('a')
    expect(done).toBe(true)
    expect(writer.pending).toBe(false)
    // 더 쓸 것이 없으면 다시 쓰지 않는다
    await writer.flush()
    expect(write).toHaveBeenCalledTimes(1)
    await writer.dispose()
  })

  it('flush 는 쓰기를 부른 자리에서 바로 시작한다(동기)', () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 5000, maxWaitMs: 5000 })
    writer.push(1)
    void writer.flush()
    expect(write).toHaveBeenCalledTimes(1)
    void writer.dispose()
  })

  it('flushAllWriteBehind 는 등록된 모든 쓰기를 비운다', async () => {
    const a = vi.fn().mockResolvedValue(undefined)
    const b = vi.fn().mockResolvedValue(undefined)
    const first = createWriteBehind<number>(a, { delayMs: 5000, maxWaitMs: 5000 })
    const second = createWriteBehind<number>(b, { delayMs: 5000, maxWaitMs: 5000 })
    first.push(1)
    second.push(2)
    await flushAllWriteBehind()
    expect(a).toHaveBeenCalledWith(1)
    expect(b).toHaveBeenCalledWith(2)
    await first.dispose()
    await second.dispose()
  })

  it('dispose 한 쓰기는 더 이상 flushAll 에 들지 않는다', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 5000, maxWaitMs: 5000 })
    await writer.dispose()
    writer.push(1)
    await flushAllWriteBehind()
    expect(write).not.toHaveBeenCalled()
    writer.cancel()
  })

  it('pagehide 때 맡긴 값을 쓴다', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 5000, maxWaitMs: 5000 })
    writer.push(7)
    window.dispatchEvent(new Event('pagehide'))
    expect(write).toHaveBeenCalledWith(7)
    await writer.dispose()
  })

  it('maxCount 만큼 쌓이면 바로 쓰고, leading 은 첫 값을 바로 쓴다', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 5000, maxWaitMs: 5000, maxCount: 3, leading: true })
    writer.push(1)
    expect(write).toHaveBeenCalledTimes(1)
    writer.push(2)
    writer.push(3)
    expect(write).toHaveBeenCalledTimes(1)
    writer.push(4)
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(4)
    await writer.dispose()
  })

  it('쓰기가 겹치지 않고 차례로 간다', async () => {
    const order: string[] = []
    let release: () => void = () => undefined
    const write = vi.fn(async (value: number) => {
      order.push(`start${value}`)
      if (value === 1) await new Promise<void>((resolve) => { release = resolve })
      order.push(`end${value}`)
    })
    const writer = createWriteBehind<number>(write, { delayMs: 10, maxWaitMs: 10 })
    writer.push(1)
    void writer.flush()
    writer.push(2)
    const second = writer.flush()
    expect(order).toEqual(['start1'])
    release()
    await second
    expect(order).toEqual(['start1', 'end1', 'start2', 'end2'])
    await writer.dispose()
  })

  it('실패는 onError 로 가고, 없으면 flush 가 던진다', async () => {
    const onError = vi.fn()
    const quiet = createWriteBehind<number>(() => Promise.reject(new Error('x')), { delayMs: 10, maxWaitMs: 10, onError })
    quiet.push(1)
    await quiet.flush()
    expect(onError).toHaveBeenCalledOnce()
    await quiet.dispose()
    const loud = createWriteBehind<number>(() => Promise.reject(new Error('boom')), { delayMs: 10, maxWaitMs: 10 })
    loud.push(1)
    await expect(loud.flush()).rejects.toThrow('boom')
    loud.cancel()
    await loud.dispose().catch(() => undefined)
  })

  it('cancel 은 맡긴 값을 버린다', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writer = createWriteBehind<number>(write, { delayMs: 10, maxWaitMs: 10 })
    writer.push(1)
    writer.cancel()
    await vi.advanceTimersByTimeAsync(50)
    await writer.flush()
    expect(write).not.toHaveBeenCalled()
    await writer.dispose()
  })
})
