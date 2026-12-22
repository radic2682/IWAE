import type { Dispatch } from 'react'
import { MagnifyingGlass, Translate, PencilSimpleLine } from '@phosphor-icons/react'
import { BoxMemoIcon, HandToolIcon, RegionCaptureIcon, TextSelectIcon } from '../../ui/icons/toolIcons'
import { LiveHighlighterIcon } from '../../pdf/LiveToolIcons'
import type { ReaderPrimaryMode, ReaderToolAction, ReaderToolState } from '../../core/readerTools'
import '../../ui/pdf-followup.css'
import { t } from '../../i18n'

interface ReaderToolbarProps {
  readonly state: ReaderToolState
  readonly dispatch: Dispatch<ReaderToolAction>
  readonly query?: string
  readonly onQueryChange?: (query: string) => void
  readonly modes?: readonly Exclude<ReaderPrimaryMode, 'idle'>[]
  readonly modeLabels?: Partial<Record<Exclude<ReaderPrimaryMode, 'idle'>, string>>
  readonly className?: string
  readonly toolsClassName?: string
  readonly buttonClassName?: string
  /** 그림 옆에 붙일 이름. 준 도구만 이름이 보인다 */
  readonly names?: Partial<Record<Exclude<ReaderPrimaryMode, 'idle'>, string>>
}

const TOOL_DEFINITIONS = {
  pan: { label: '손 도구', icon: () => <HandToolIcon size={17} /> },
  'text-select': { label: '텍스트 선택', icon: () => <TextSelectIcon size={17} /> },
  'region-select': { label: '영역 선택', icon: () => <RegionCaptureIcon size={17} /> },
  highlight: { label: '형광펜', icon: () => <LiveHighlighterIcon size={17} /> },
  translate: { label: '번역', icon: (active: boolean) => <Translate size={17} weight={active ? 'bold' : 'regular'} aria-hidden="true" /> },
  'box-memo': { label: '박스 메모', icon: () => <BoxMemoIcon size={17} /> },
  edit: { label: 'PDF 편집', icon: (active: boolean) => <PencilSimpleLine size={17} weight={active ? 'bold' : 'regular'} aria-hidden="true" /> },
} as const

export function ReaderToolbar({
  state,
  dispatch,
  query,
  onQueryChange,
  modes = ['text-select', 'region-select', 'highlight', 'translate'],
  modeLabels,
  className = '',
  toolsClassName = '',
  buttonClassName = '',
  names,
}: ReaderToolbarProps) {
  const searchEnabled = query !== undefined && onQueryChange !== undefined
  return (
    <div className={`reader-toolbar${className ? ` ${className}` : ''}`} role="toolbar" aria-label={t('문서 읽기 도구')}>
      {searchEnabled ? (
        <div
          className={`reader-search${state.searchExpanded ? ' reader-search-expanded' : ''}`}
          onMouseEnter={() => dispatch({ type: 'expand-search' })}
          onMouseLeave={() => dispatch({ type: 'collapse-search' })}
        >
          <button
            type="button"
            className="reader-tool-button"
            aria-label={t('검색')}
            aria-expanded={state.searchExpanded}
            aria-pressed={state.searchPinned}
            onClick={() => dispatch({ type: 'set-search-pinned', pinned: !state.searchPinned })}
          >
            <MagnifyingGlass size={17} weight="bold" aria-hidden="true" />
          </button>
          {state.searchExpanded ? (
            <input
              type="search"
              aria-label={t('문서 검색')}
              value={query}
              onChange={(event) => onQueryChange(event.currentTarget.value)}
            />
          ) : null}
        </div>
      ) : null}
      <div className={`reader-primary-tools${toolsClassName ? ` ${toolsClassName}` : ''}`}>
        {modes.map((mode) => {
          const definition = TOOL_DEFINITIONS[mode]
          const label = t(modeLabels?.[mode] ?? definition.label)
          const active = state.primary === mode
          const name = names?.[mode]
          return (
            <button
              key={mode}
              type="button"
              className={`reader-tool-button${buttonClassName ? ` ${buttonClassName}` : ''}${name === undefined ? '' : ' tb-named'}${active ? ' reader-tool-button-active toolbar-tool-btn-active tb-current' : ''}`}
              aria-label={label}
              title={label}
              data-tour={mode === 'region-select' ? 'region-capture' : undefined}
              aria-pressed={active}
              onClick={(event) => {
                // 초점 테두리가 남아 두 도구가 켜진 것처럼 보이지 않게
                event.currentTarget.blur()
                dispatch({ type: 'toggle', mode })
              }}
            >
              {definition.icon(active)}
              {name === undefined ? null : <span className="tb-name">{name}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
