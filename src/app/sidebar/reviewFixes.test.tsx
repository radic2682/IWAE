// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Sidebar } from './Sidebar'
import type { VaultTreeNode } from '../../core/vaultTree'
import type { VersionGroup } from '../../core/versionGroups'

const docs = [
  { docId: 'bbbbbbbbbbbb', title: 'B', pages: 1 },
  { docId: 'cccccccccccc', title: 'C', pages: 1 },
  { docId: 'dddddddddddd', title: 'D', pages: 1 },
]
const tree: readonly VaultTreeNode[] = docs.map((doc) => ({ id: `pdf:${doc.docId}`, kind: 'pdf', name: doc.title, folderPath: '', doc }))
const group = (anchor: string, other: string): VersionGroup => ({
  id: 'g1', title: 'Set', anchorDocId: anchor, defaultDocId: anchor,
  versions: [{ docId: anchor, label: 'v1', addedAt: 'x' }, { docId: other, label: 'v2', addedAt: 'x' }],
})

function show(versionGroup: VersionGroup, onReorderNode = vi.fn()) {
  const actions = { onOpen: vi.fn(), onPin: vi.fn(), onRename: vi.fn(), onRemove: vi.fn(), onDissolve: vi.fn(), onAddVersion: vi.fn(), onRenameGroup: vi.fn() }
  render(<Sidebar library={docs} notebooks={[]} tree={tree} onOpenDoc={vi.fn()} onOpenNote={vi.fn()} onAddDoc={vi.fn()} openDocIds={[]} versionGroups={{ g1: versionGroup }} versionActions={actions} openNotePaths={[]} onReorderNode={onReorderNode} />)
  return { actions, onReorderNode }
}

describe('Sidebar 버전 묶음', () => {
  it('대표 자리 문서가 없으면 남은 판이 묶음 줄로 보인다', () => {
    show(group('aaaaaaaaaaaa', 'bbbbbbbbbbbb'))
    expect(screen.getByRole('button', { name: 'Set v2' })).toBeDefined()
  })

  it('Alt+↑ 는 숨은 판 줄을 건너뛴다', () => {
    const { onReorderNode } = show(group('bbbbbbbbbbbb', 'cccccccccccc'))
    fireEvent.keyDown(screen.getByRole('button', { name: 'D' }).closest('li')!, { key: 'ArrowUp', altKey: true })
    expect(onReorderNode).toHaveBeenCalledWith(expect.objectContaining({ targetNodeId: 'pdf:bbbbbbbbbbbb' }))
  })

  it('버전 알약을 끄는 중 Esc 를 누르면 놓아도 빼지 않는다', () => {
    const { actions } = show(group('bbbbbbbbbbbb', 'cccccccccccc'))
    fireEvent.click(screen.getByRole('button', { name: 'Set 펼치기' }))
    const pill = screen.getByRole('button', { name: /v2 버전으로/ })
    fireEvent.pointerDown(pill, { button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(window, { clientX: 300, clientY: 300 })
    expect(actions.onRemove).not.toHaveBeenCalled()
  })
})
