import type { MarkdownViewMode } from '../../core/markdownEditMode'
import { t } from '../../i18n'

const OPTIONS: readonly { readonly id: MarkdownViewMode; readonly label: string; readonly hint: string }[] = [
  { id: 'read', label: '읽기', hint: '읽기 화면' },
  { id: 'wysiwyg', label: '편집', hint: '읽기 화면처럼 보면서 고치기' },
  { id: 'source', label: '원문', hint: 'Markdown 글자를 그대로 고치기' },
  { id: 'split', label: '나란히', hint: '왼쪽에서 고치고 오른쪽에서 보기' },
]

/** 문서 도구줄의 보기 방식 고르개: 읽기 · 편집 · 원문 · 나란히. Ctrl+E 는 읽기 ↔ 마지막으로 쓴 고치는 방식 */
export function MarkdownModeSwitch({ mode, onChange }: { readonly mode: MarkdownViewMode; readonly onChange: (mode: MarkdownViewMode) => void }) {
  return (
    <div className="md-mode-switch" role="group" aria-label={t('Markdown 보기 방식')}>
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`md-mode-option${mode === option.id ? ' md-mode-option-on' : ''}`}
          aria-pressed={mode === option.id}
          title={t(option.hint)}
          onClick={() => { if (mode !== option.id) onChange(option.id) }}
        >
          {t(option.label)}
        </button>
      ))}
    </div>
  )
}
