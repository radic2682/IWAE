import { Extension, InputRule } from '@tiptap/core'
import type { Node as ProseNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { openForEditing, type DocNode } from '../../../core/markdownEditCodec'
import { sanitizeFlowHtml } from '../../../core/markdown'

/**
 * 치는 느낌: 기본 확장이 못 하는 Markdown 단축 입력 · 지우기 · 붙여 넣기.
 * - `[ ] ` · `[x] ` 가 글머리 항목 안에서도 그 항목을 할 일로 바꾼다
 * - `[글](주소)` 를 다 치면 링크가 된다
 * - ```언어 + Enter 가 코드 블록이 된다
 * - 제목 · 인용의 맨 앞에서 Backspace 를 누르면 본문으로 돌아온다
 * - text/plain 만 있는 Markdown 글을 붙이면 서식으로 바뀐다(HTML 이 있으면 걸러서 GFM 으로 받는다)
 */

/** 붙여 넣은 글이 Markdown 서식을 쓰고 있는가(그냥 글이면 기본 붙여 넣기에 맡긴다) */
export function looksLikeMarkdown(text: string): boolean {
  const block = /^[ \t]{0,3}(?:#{1,6}[ \t]+\S|[-*+][ \t]+\S|\d{1,9}[.)][ \t]+\S|>[ \t]?\S|```|~~~|(?:[-*_][ \t]*){3,}$|\|.+\||[-*+][ \t]+\[[ xX]\][ \t])/mu
  const inline = /\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|!?\[[^\]\n]+\]\([^)\s]+\)/u
  return block.test(text) || inline.test(text)
}

/** 붙여 넣은 HTML 의 앞 거르기: 스크립트 · 스타일 · 이벤트 속성을 없앤다. 남은 것은 편집기 스키마(GFM)가 알아보는 것만 받는다 */
export function cleanPastedHtml(html: string): string {
  return sanitizeFlowHtml(html)
}

function insertMarkdown(text: string, insert: (content: DocNode | DocNode[]) => boolean): boolean {
  const opened = openForEditing(text.replace(/\r\n?/gu, '\n'))
  if (opened.front !== '' || opened.hasReferences) return false
  const blocks = opened.doc.content ?? []
  if (blocks.length === 0) return false
  // 문단 하나면 글 가운데에 이어 붙는다
  const only = blocks.length === 1 ? blocks[0] : undefined
  if (only?.type === 'paragraph') return insert(only.content ?? [])
  return insert(blocks)
}

export const MarkdownTyping = Extension.create({
  name: 'markdownTyping',
  priority: 1000,

  addInputRules() {
    const link = this.editor.schema.marks.link
    return [
      // 글머리 항목 안의 `[ ] ` → 그 항목만 할 일로(바깥 목록은 쪼개진다)
      new InputRule({
        find: /^\s*\[([ xX]?)\]\s$/u,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          const item = $from.depth >= 3 ? $from.node($from.depth - 1) : null
          const list = $from.depth >= 3 ? $from.node($from.depth - 2) : null
          if (item?.type.name !== 'listItem' || list?.type.name !== 'bulletList') return null
          const { schema, tr } = state
          const taskList = schema.nodes.taskList
          const taskItem = schema.nodes.taskItem
          if (taskList === undefined || taskItem === undefined) return null
          const itemIndex = $from.index($from.depth - 2)
          const listStart = $from.before($from.depth - 2)
          tr.delete(range.from, range.to)
          const edited = tr.doc.nodeAt(listStart)
          if (edited === null) return null
          // 그 항목만 할 일 목록으로 떼어 내고, 앞뒤 항목은 글머리 목록으로 남긴다
          const parts = []
          const keep = (from: number, to: number) => {
            const items: ProseNode[] = []
            for (let index = from; index < to; index += 1) items.push(edited.child(index))
            if (items.length > 0) parts.push(list.type.create(list.attrs, items))
          }
          keep(0, itemIndex)
          const converted = taskItem.create({ checked: match[1]?.toLowerCase() === 'x' }, edited.child(itemIndex).content)
          parts.push(taskList.create({ tight: list.attrs.tight, bullet: list.attrs.bullet }, converted))
          keep(itemIndex + 1, edited.childCount)
          tr.replaceWith(listStart, listStart + edited.nodeSize, parts)
          // 커서는 바뀐 항목의 첫 문단 처음에
          let caret = listStart
          for (const part of parts) {
            if (part.type === taskList) { caret += 3; break }
            caret += part.nodeSize
          }
          tr.setSelection(TextSelection.near(tr.doc.resolve(caret)))
          return undefined
        },
      }),
      // [글](주소)
      ...(link === undefined ? [] : [new InputRule({
        find: /(?<!!)\[([^\]\n]+)\]\(([^)\s]+)\)$/u,
        handler: ({ state, range, match }) => {
          const label = match[1] ?? ''
          const href = match[2] ?? ''
          const tr = state.tr.replaceWith(range.from, range.to, state.schema.text(label, [link.create({ href })]))
          tr.removeStoredMark(link)
          return undefined
        },
      })]),
    ]
  },

  addKeyboardShortcuts() {
    return {
      // ```ts + Enter → 코드 블록(언어는 정보 문자열로)
      Enter: ({ editor }) => {
        const { selection } = editor.state
        if (!selection.empty) return false
        const { $from } = selection
        if ($from.parent.type.name !== 'paragraph' || $from.parent.childCount > 1) return false
        const fence = /^```([^\s`]*)$/u.exec($from.parent.textContent)
        if (fence === null) return false
        const language = fence[1] ?? ''
        const chain = editor.chain().deleteRange({ from: $from.start(), to: $from.end() })
        return (language === '' ? chain.setCodeBlock() : chain.setCodeBlock({ language })).run()
      },
      // 제목 · 인용의 맨 앞에서 Backspace → 본문
      Backspace: ({ editor }) => {
        const { selection } = editor.state
        if (!selection.empty) return false
        const { $from } = selection
        if ($from.parentOffset !== 0) return false
        if ($from.parent.type.name === 'heading') return editor.commands.setParagraph()
        if ($from.parent.type.name === 'paragraph' && $from.depth >= 2 && $from.node($from.depth - 1).type.name === 'blockquote' && $from.index($from.depth - 1) === 0) {
          return editor.commands.lift('blockquote')
        }
        return false
      },
    }
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        key: new PluginKey('markdownPaste'),
        props: {
          transformPastedHTML: (html) => cleanPastedHtml(html),
          handlePaste: (view, event) => {
            const data = event.clipboardData
            if (data === null || data.files.length > 0) return false
            if (data.getData('text/html').trim() !== '') return false
            if (view.state.selection.$from.parent.type.spec.code === true) return false
            const text = data.getData('text/plain')
            if (text === '' || !looksLikeMarkdown(text)) return false
            const done = insertMarkdown(text, (content) => editor.chain().focus().insertContent(content).run())
            if (done) event.preventDefault()
            return done
          },
        },
      }),
    ]
  },
})
