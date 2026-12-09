import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { t } from '../../../i18n'
import { CODE_LANGUAGES, codeLowlight, pickerValueOf } from './codeHighlight'

/**
 * 코드 블록: 언어별 색칠(codeHighlight) + 오른쪽 위 언어 고르개. 울타리의 정보 문자열은 language 속성에 그대로 담겨
 * 저장할 때 ```ts 가 그대로 돌아온다(고르개가 모르는 언어도 목록에 덧붙여 지켜 준다).
 */
export const EditorCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node: initial, editor, getPos }) => {
      let node = initial
      const dom = document.createElement('div')
      dom.className = 'md-code-block'
      const bar = dom.appendChild(document.createElement('div'))
      bar.className = 'md-code-lang'
      bar.contentEditable = 'false'
      const select = bar.appendChild(document.createElement('select'))
      select.className = 'md-code-lang-select'
      select.setAttribute('aria-label', t('코드 언어'))
      select.tabIndex = -1
      const pre = dom.appendChild(document.createElement('pre'))
      const code = pre.appendChild(document.createElement('code'))

      const paint = () => {
        const info = typeof node.attrs.language === 'string' ? node.attrs.language : ''
        const value = pickerValueOf(info)
        select.replaceChildren()
        const add = (id: string, label: string) => {
          const option = select.appendChild(document.createElement('option'))
          option.value = id
          option.textContent = label
        }
        add('', t('일반 글'))
        for (const language of CODE_LANGUAGES) add(language.id, language.label)
        // 고르개가 모르는 정보 문자열(mermaid · ts title="a")은 그대로 보이고 지켜진다
        if (value === null) add(info, info)
        select.value = value ?? info
        dom.dataset.language = info
      }
      paint()
      select.addEventListener('change', () => {
        const position = getPos()
        if (position === undefined) return
        const language = select.value === '' ? null : select.value
        editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, language }))
        editor.view.focus()
      })
      // 고르개를 누를 때 편집기가 커서를 옮기거나 끌기를 시작하지 않게
      return {
        dom,
        contentDOM: code,
        update(next) {
          if (next.type !== node.type) return false
          node = next
          paint()
          return true
        },
        stopEvent: (event) => event.target === select,
        ignoreMutation: (mutation) => !code.contains(mutation.target),
      }
    }
  },
}).configure({ lowlight: codeLowlight, defaultLanguage: null })
