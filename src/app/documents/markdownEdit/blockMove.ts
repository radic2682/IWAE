import type { Node as ProseNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'

/** 맨 위 블록 하나의 자리: 몇 번째이고 문서 안 어디서 어디까지인가 */
export interface TopBlock {
  readonly index: number
  readonly from: number
  readonly to: number
  readonly node: ProseNode
}

export function topBlocks(state: EditorState): TopBlock[] {
  const blocks: TopBlock[] = []
  state.doc.forEach((node, offset, index) => { blocks.push({ index, from: offset, to: offset + node.nodeSize, node }) })
  return blocks
}

/**
 * 맨 위 블록 index 를 slot 번째 틈(0 = 맨 앞, n = 맨 뒤)으로 옮기는 트랜잭션. 제자리(자기 앞뒤 틈)로의 이동이면 null.
 * 옮긴 블록 안에 커서를 둔다.
 */
export function moveTopBlock(state: EditorState, index: number, slot: number): Transaction | null {
  const blocks = topBlocks(state)
  const block = blocks[index]
  if (block === undefined || slot < 0 || slot > blocks.length || slot === index || slot === index + 1) return null
  const target = slot === blocks.length ? state.doc.content.size : (blocks[slot]?.from ?? state.doc.content.size)
  const tr = state.tr.delete(block.from, block.to)
  const at = slot > index ? target - block.node.nodeSize : target
  tr.insert(at, block.node)
  const inside = Math.min(at + 1, tr.doc.content.size)
  tr.setSelection(TextSelection.near(tr.doc.resolve(inside)))
  return tr.scrollIntoView()
}

/** 글자 수 · 단어 수(공백 · 줄바꿈은 글자에 세지 않는다. 단어는 빈칸으로 나뉜 덩이) */
export function countText(state: EditorState): { readonly chars: number; readonly words: number } {
  const text = state.doc.textBetween(0, state.doc.content.size, '\n', ' ')
  const chars = Array.from(text.replace(/\s+/gu, '')).length
  const words = text.split(/\s+/u).filter((word) => word !== '').length
  return { chars, words }
}
