// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { clearUndo, recordUndo, redo, undo } from '../undoStack'
import { usePdfOverlays } from './usePdfOverlays'
import { createInk, createTextBox, type PdfTextBox } from '../../core/pdfOverlays'

const stroke = (x: number) => createInk(0, [[x, 0], [x, 10]])
const tick = () => act(async () => { await Promise.resolve() })

beforeEach(() => clearUndo())

it('잇달아 그은 획은 하나씩 되돌린다', async () => {
  const { result } = renderHook(() => usePdfOverlays(null))
  for (const x of [1, 2, 3]) {
    act(() => result.current.add('doc', stroke(x)))
    await tick()
  }
  act(() => { undo() })
  expect(result.current.overlays.doc).toHaveLength(2)
  act(() => { undo() })
  act(() => { undo() })
  expect(result.current.overlays.doc ?? []).toHaveLength(0)
})

it('지우개로 여럿을 지운 것은 한 번에 모두 살아나고 다시 하기는 모두 지운다', async () => {
  const { result } = renderHook(() => usePdfOverlays(null))
  const items = [stroke(1), stroke(2), stroke(3)]
  for (const item of items) act(() => result.current.add('doc', item))
  clearUndo()
  for (const item of items) {
    act(() => result.current.remove('doc', item.id))
    await tick()
  }
  act(() => { undo() })
  expect(result.current.overlays.doc?.map((item) => item.id)).toEqual(items.map((item) => item.id))
  act(() => { redo() })
  expect(result.current.overlays.doc ?? []).toHaveLength(0)
})

it('합친 고침은 첫 고침 전으로 돌아가고, 사이에 다른 곳에서 바뀐 것은 남긴다', async () => {
  const { result } = renderHook(() => usePdfOverlays(null))
  const box = createTextBox(0, 0, 0, { text: 'a' })
  act(() => result.current.add('doc', box))
  act(() => result.current.add('other', createTextBox(0, 50, 50, { text: '남의 것' })))
  clearUndo()
  const text = () => (result.current.overlays.doc?.find((item) => item.id === box.id) as PdfTextBox).text
  act(() => result.current.update('doc', box.id, { text: 'ab' }))
  await tick()
  // 다른 창에서 들어온 변경 흉내: 되돌리기에 남기지 않는 경로
  act(() => result.current.remapPages('other', new Map([[0, 1]]), { undoable: false }))
  await tick()
  act(() => result.current.update('doc', box.id, { text: 'abc' }))
  await tick()
  act(() => { undo() })
  expect(text()).toBe('a')
  expect(result.current.overlays.other?.[0]?.page).toBe(1)
  act(() => { redo() })
  expect(text()).toBe('abc')
})

it('변화를 담은 기록을 합치면 처음의 전 상태와 마지막 후 상태가 남고, 사이의 바깥 변경은 보존한다', async () => {
  let state: Record<string, number> = { mine: 0 }
  const apply = (from: Record<string, number>, to: Record<string, number>) => {
    state = { ...state, mine: state.mine === from.mine ? to.mine! : state.mine! }
  }
  const edit = (value: number) => {
    const before = state
    const after = { ...state, mine: value }
    state = after
    recordUndo({ key: 'k', change: { before, after, apply }, undo: () => apply(after, before), redo: () => apply(before, after) })
  }
  edit(1)
  await Promise.resolve()
  state = { ...state, other: 9 }
  edit(2)
  undo()
  expect(state).toEqual({ mine: 0, other: 9 })
  redo()
  expect(state).toEqual({ mine: 2, other: 9 })
})
