// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import type { MemoNote, MemoNoteBlock } from '../core/memoNote'
import type { MemoNoteApi } from './memoNoteContext'
import { MemoNoteContext } from './memoNoteContext'
import { NoteFlow } from './NoteFlow'
import { useNoteFlowController } from './useNoteFlowController'
import type { PersistentPdfHighlight } from './persistentHighlight'

afterEach(cleanup)

const note = (...blocks: MemoNoteBlock[]): MemoNote => ({ version: 1, blocks })
const highlight = (id: string): PersistentPdfHighlight => ({ id, color: 'yellow', note: id, anchor: { docId: 'd', page: 0, coordSpace: 'pdfium-page', rects: [], charRange: [0, 1], quote: id, prefix: '', suffix: '' } }) as PersistentPdfHighlight

function setup() {
  // 카드 a 는 b 의 형광펜(hb)과 c 의 형광펜(hc, 다른 노트)을 원문으로 더해 두었다
  const notes = new Map<string, MemoNote>([
    ['N', note({ id: 'a', kind: 'memo', highlightId: 'ha', refs: ['hb', 'hc', 'hx'] }, { id: 'b', kind: 'memo', highlightId: 'hb' })],
    ['M', note({ id: 'c', kind: 'memo', highlightId: 'hc' })],
  ])
  const api = {
    entries: [{ path: 'N', title: 'N' }, { path: 'M', title: 'M' }],
    openPath: null, openNote: null, openTitle: null,
    noteAt: (path: string) => notes.get(path) ?? null,
    updateNoteAt: (path: string, change: (current: MemoNote) => MemoNote) => { notes.set(path, change(notes.get(path)!)) },
    notesOf: () => [],
  } as unknown as MemoNoteApi
  const removed = vi.fn()
  const hook = renderHook(() => useNoteFlowController({ api, path: 'N', highlights: ['ha', 'hb', 'hc', 'hx'].map(highlight), otherLabel: '다른 문서', onHighlightRemoved: removed, onJump: vi.fn() }))
  return { hook, api, notes, removed }
}

describe('카드 지우기와 함께 쓰는 원문', () => {
  it('다른 메모 블록이 본 메모로 쓰는 형광펜은 남긴다', () => {
    const { hook, notes, removed } = setup()
    act(() => hook.result.current.flowProps.onDeleteBlocks!(['a']))
    expect(removed.mock.calls.map((call) => call[0])).toEqual(['ha', 'hx'])
    expect(notes.get('N')!.blocks.map((block) => block.id)).toEqual(['b'])
  })

  it('함께 지우는 카드의 형광펜은 지운다', () => {
    const { hook, removed } = setup()
    act(() => hook.result.current.flowProps.onDeleteBlocks!(['a', 'b']))
    expect(new Set(removed.mock.calls.map((call) => call[0]))).toEqual(new Set(['ha', 'hb', 'hx']))
  })
})

describe('쓰던 글 저장', () => {
  it('쓰는 사이 블록이 밖에서 지워졌어도 쓴 글을 끝에 남긴다', () => {
    const { hook, notes } = setup()
    act(() => hook.result.current.flowProps.onSaveText('gone', { text: '쓰던 글', html: '' }))
    expect(notes.get('N')!.blocks.at(-1)).toEqual({ id: 'gone', kind: 'text', text: '쓰던 글' })
    act(() => hook.result.current.flowProps.onSaveText('empty', { text: ' ', html: '' }))
    expect(notes.get('N')!.blocks.some((block) => block.id === 'empty')).toBe(false)
  })
})

describe('블록 메뉴의 지우기', () => {
  it('여러 개 지우기처럼 카드를 통째로 지운다', () => {
    const onDeleteBlocks = vi.fn()
    const onDeleteMemo = vi.fn()
    const noop = vi.fn()
    const { container } = render(
      <MemoNoteContext.Provider value={null}>
        <NoteFlow items={[{ kind: 'memo', key: 'a', highlight: highlight('ha'), extraHighlights: [highlight('hb')] }]} editingKey={null} activeKey={null} pageSizeOf={() => undefined}
          onEdit={noop} onActivate={noop} onSaveMemo={noop} onCancelDraft={noop} onSaveText={noop} onRemoveText={noop} onRecolor={noop}
          onDeleteMemo={onDeleteMemo} onDeleteBlocks={onDeleteBlocks} onToggleCollapse={noop} onMove={noop} onJump={noop} />
      </MemoNoteContext.Provider>,
    )
    fireEvent.contextMenu(container.querySelector('.pdf-memo-card-flow')!)
    fireEvent.click(screen.getByRole('menuitem', { name: '형광펜과 메모 지우기' }))
    expect(onDeleteBlocks).toHaveBeenCalledWith(['a'])
    expect(onDeleteMemo).not.toHaveBeenCalled()
  })
})
