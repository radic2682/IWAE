import type { MarkdownViewMode } from '../../core/markdownEditMode'
import { t } from '../../i18n'

const OPTIONS: readonly { readonly id: MarkdownViewMode; readonly label: string; readonly hint: string }[] = [
  { id: 'read', label: '읽기', hint: '읽기 화면' },
  { id: 'wysiwyg', label: '편집', hint: '읽기 화면처럼 보면서 고치기' },
  { id: 'source', label: '원문', hint: 'Markdown 글자를 그대로 고치기' },
  { id: 'split', label: '나란히', hint: '왼쪽에서 고치고 오른쪽에서 보기' },
]

/**
 * 문서 도구줄의 보기 방식 고르개: 읽기 · 편집 · 원문 · 나란히. Ctrl+E 는 읽기 ↔ 마지막으로 쓴 고치는 방식.
 * IWAE 에서 만들지 않은(가져온) 파일은 editAllowed 가 false 라 읽기와 「편집 허용」만 보인다.
 */
export function MarkdownModeSwitch({ mode, onChange, editAllowed = true, onAllowEdit }: {
  readonly mode: MarkdownViewMode
  readonly onChange: (mode: MarkdownViewMode) => void
  readonly editAllowed?: boolean
  readonly onAllowEdit?: () => void
}) {
  const options = editAllowed ? OPTIONS : OPTIONS.slice(0, 1)
  return (
    <>
      <div className="md-mode-switch" role="group" aria-label={t('Markdown 보기 방식')}>
        {options.map((option) => (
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
      {editAllowed ? null : (
        <button
          type="button"
          className="md-allow-edit"
          title={t('이 파일을 IWAE에서 고칠 수 있게 합니다')}
          aria-label={t('편집 허용')}
          onClick={() => onAllowEdit?.()}
        >
          {t('편집 허용')}
        </button>
      )}
    </>
  )
}
