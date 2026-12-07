// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startInternalDrag } from './internalDrag'

describe('startInternalDrag 이동 알림', () => {
  const original = document.elementFromPoint
  afterEach(() => { document.elementFromPoint = original })

  it('프레임마다 한 번, 마지막 위치로 알리고 놓을 때 밀린 것을 먼저 비운다', async () => {
    document.elementFromPoint = () => document.body
    const onOver = vi.fn()
    startInternalDrag({ clientX: 0, clientY: 0, pointerId: 1 }, {}, { onOver })
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 20, clientY: 30, pointerId: 1 })
    expect(onOver).not.toHaveBeenCalled()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    expect(onOver).toHaveBeenCalledTimes(1)
    expect(onOver).toHaveBeenLastCalledWith(null, 20, 30)
    fireEvent.pointerMove(window, { clientX: 40, clientY: 50, pointerId: 1 })
    fireEvent.pointerUp(window, { clientX: 40, clientY: 50, pointerId: 1 })
    expect(onOver).toHaveBeenCalledTimes(2)
    expect(onOver).toHaveBeenLastCalledWith(null, 40, 50)
  })
})
