import { Extension, Node } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import Code from '@tiptap/extension-code'
import Image from '@tiptap/extension-image'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import TaskItem from '@tiptap/extension-task-item'
import TaskList from '@tiptap/extension-task-list'
import { sanitizeFlowHtml } from '../../../core/markdown'
import { restoreDocumentStyles } from '../../runtimeStyle'
import { t } from '../../../i18n'
import { EditorCodeBlock } from './codeBlock'
import { MarkdownTyping } from './typing'

/**
 * 「편집」 보기의 Tiptap 확장. Markdown 의 GFM 만 다룬다: 제목 · 목록(중첩) · 할 일 · 표 · 코드 울타리 · 링크 · 그림 · 인용 · 수평선 · 인라인 코드 · 취소선.
 * 읽기 화면이 그리지 않는 것(밑줄 · 색 · 정렬)은 없다. 편집기가 모르는 HTML 조각은 원문 그대로 지니는 원자 노드로 둔다.
 *
 * 노드 · 표식에 붙인 속성(rendered: false)은 화면에 그리지 않고 Markdown 으로 되돌릴 때 원문의 모양(글머리 기호 · 번호 방식 · 굵게 기호 …)을 따르는 데만 쓴다(core/markdownEditCodec).
 */

export type ImageResolver = (source: string) => Promise<string | null>

const hidden = (fallback: unknown) => ({ default: fallback, rendered: false })

const FidelityAttributes = Extension.create({
  name: 'markdownFidelity',
  addGlobalAttributes() {
    return [
      { types: ['bulletList', 'orderedList', 'taskList'], attributes: { tight: hidden(true) } },
      { types: ['bulletList', 'taskList'], attributes: { bullet: hidden('-') } },
      { types: ['orderedList'], attributes: { delim: hidden('.'), same: hidden(false) } },
      { types: ['bold'], attributes: { markup: hidden('**') } },
      { types: ['italic'], attributes: { markup: hidden('*') } },
      { types: ['horizontalRule'], attributes: { markup: hidden('---') } },
      { types: ['tableHeader', 'tableCell'], attributes: { align: hidden(null) } },
      { types: ['link'], attributes: { autolink: hidden(false) } },
    ]
  },
})

/** 원문의 줄바꿈(문단 안의 Enter). 읽기 화면처럼 빈칸으로 보이고, 저장하면 다시 줄바꿈이 된다 */
const SoftBreak = Node.create({
  name: 'softBreak',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  parseHTML: () => [{ tag: 'span[data-soft-break]' }],
  renderHTML: () => ['span', { 'data-soft-break': '', class: 'md-soft-break' }],
})

/** 글 가운데의 HTML 조각(`<kbd>` 같은 것): 원문 그대로 지닌다 */
const HtmlInline = Node.create({
  name: 'htmlInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { html: { default: '', parseHTML: (element: HTMLElement) => element.getAttribute('data-html') ?? element.textContent ?? '', rendered: false } }
  },
  parseHTML: () => [{ tag: 'span[data-html-inline]' }],
  renderHTML: ({ node }) => ['span', { 'data-html-inline': '', 'data-html': String(node.attrs.html), class: 'md-html-inline' }, String(node.attrs.html)],
})

/** 블록 HTML 조각(`<div>…</div>`): 읽기 화면처럼 그려 보이고, 더블클릭하면 원문을 고친다 */
const HtmlBlock = Node.create({
  name: 'htmlBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { html: { default: '', parseHTML: (element: HTMLElement) => element.getAttribute('data-html') ?? '', rendered: false } }
  },
  parseHTML: () => [{ tag: 'div[data-html-block]' }],
  renderHTML: ({ node }) => ['div', { 'data-html-block': '', 'data-html': String(node.attrs.html), class: 'md-html-block' }],
  addNodeView() {
    return ({ node: initial, editor, getPos }) => {
      let node = initial
      const dom = document.createElement('div')
      dom.className = 'md-html-block'
      dom.contentEditable = 'false'
      dom.title = t('두 번 눌러 HTML을 고칩니다')
      const preview = dom.appendChild(document.createElement('div'))
      preview.className = 'md-html-preview'
      const paint = () => {
        preview.innerHTML = sanitizeFlowHtml(String(node.attrs.html))
        restoreDocumentStyles(preview)
        dom.dataset.empty = String(node.attrs.html).trim() === '' ? 'true' : 'false'
      }
      paint()
      const edit = () => {
        if (dom.querySelector('textarea') !== null) return
        const area = dom.appendChild(document.createElement('textarea'))
        area.className = 'md-html-source'
        area.value = String(node.attrs.html)
        area.spellcheck = false
        area.rows = Math.min(Math.max(area.value.split('\n').length, 2), 14)
        preview.hidden = true
        area.focus()
        // remove() 가 blur 를 다시 부른다: 먼저 온 결정(취소)만 따른다
        let closed = false
        const done = (commit: boolean) => {
          if (closed || !area.isConnected) return
          closed = true
          const value = area.value
          area.remove()
          preview.hidden = false
          const position = getPos()
          if (commit && position !== undefined && value !== node.attrs.html) {
            editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, html: value }))
          }
        }
        area.addEventListener('blur', () => done(true))
        area.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') { event.preventDefault(); done(false) }
          event.stopPropagation()
        })
      }
      dom.addEventListener('dblclick', edit)
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false
          node = next
          paint()
          return true
        },
        stopEvent: (event) => event.target instanceof HTMLTextAreaElement,
        ignoreMutation: () => true,
      }
    }
  },
})

/** 그림: 문서 안 상대 경로는 파일을 읽어 보인다(읽기 화면과 같은 길). 저장하는 글에는 원래 경로가 그대로 남는다 */
function editorImage(resolve: ImageResolver | undefined) {
  return Image.extend({
  addNodeView() {
    return ({ node: initial }) => {
      let node = initial
      const image = document.createElement('img')
      image.draggable = false
      let shown = ''
      const paint = () => {
        const source = String(node.attrs.src ?? '')
        image.alt = String(node.attrs.alt ?? '')
        if (node.attrs.title) image.title = String(node.attrs.title)
        else image.removeAttribute('title')
        image.dataset.mdSrc = source
        if (source === shown) return
        shown = source
        if (/^(?:data:|blob:)/iu.test(source)) {
          image.src = source
          return
        }
        image.removeAttribute('src')
        // 바깥 주소 그림은 읽기 화면처럼 불러오지 않는다(요청이 밖으로 나가지 않게). 글에는 그대로 남는다
        if (/^(?:[a-z][a-z\d+.-]+:|\/\/)/iu.test(source)) {
          image.classList.add('md-image-missing')
          return
        }
        void resolve?.(source).then((url: string | null) => {
          if (shown !== source) return
          if (url === null) image.classList.add('md-image-missing')
          else {
            image.classList.remove('md-image-missing')
            image.src = url
          }
        })
      }
      paint()
      return {
        dom: image,
        update(next) {
          if (next.type !== node.type) return false
          node = next
          paint()
          return true
        },
      }
    }
  },
  })
}

/**
 * 빈 문서 · 커서가 있는 빈 블록 · 빈 제목에 흐리게 보이는 안내.
 * 목록 · 표 칸 안의 빈 문단은 글이 어수선해져서 CSS 에서 감춘다(안내 글 자체는 달아 둔다).
 */
export function placeholderText({ node, editor, hasAnchor }: { node: { type: { name: string }; attrs: Record<string, unknown> }; editor: { isEmpty: boolean }; hasAnchor: boolean }): string {
  if (node.type.name === 'heading') return t('제목 {level}', { level: String(node.attrs.level ?? 1) })
  if (node.type.name !== 'paragraph') return ''
  if (editor.isEmpty) return t("제목을 쓰거나 '/'로 블록을 넣으세요")
  return hasAnchor ? t("'/'를 눌러 블록 넣기") : ''
}

export function markdownEditExtensions(options: { readonly resolveImage?: ImageResolver } = {}) {
  return [
    StarterKit.configure({
      code: false,
      codeBlock: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: false, linkOnPaste: true },
    }),
    // **`코드`** 처럼 굵게와 코드를 함께 쓸 수 있다. 코드 단축키는 Ctrl+E 가 아니라(그것은 읽기 ↔ 편집 전환) Ctrl+Shift+E
    Code.extend({
      excludes: '',
      addKeyboardShortcuts() {
        return { 'Mod-Shift-e': () => this.editor.commands.toggleCode() }
      },
    }),
    editorImage(options.resolveImage).configure({ inline: true, allowBase64: true }),
    EditorCodeBlock.configure({ enableTabIndentation: true, tabSize: 2 }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    SoftBreak,
    HtmlInline,
    HtmlBlock,
    FidelityAttributes,
    MarkdownTyping,
    Placeholder.configure({ showOnlyCurrent: false, includeChildren: true, placeholder: placeholderText }),
  ]
}
