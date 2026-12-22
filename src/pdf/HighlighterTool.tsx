import { t } from '../i18n'
import { useHighlightColors } from '../app/documents/highlightColorStyle'
import { highlightColorLabel } from '../core/highlightColors'
import { useHighlightTool } from './highlightToolStore'
import { EraserIcon } from '../ui/icons/toolIcons'
import { LiveHighlighterIcon } from './LiveToolIcons'
import { DocFormatStrip, StripSep, StripToggle } from './PdfOverlayPalette'

/**
 * 문서 도구줄의 형광펜(PDF·Markdown 공통): 누르면 형광펜 모드. 색과 지우개는 다른 도구처럼
 * 도구줄 아래 서식 띠(HighlighterStrip)에 나온다.
 */
export function HighlighterToolbarControl({ active, onActiveChange, buttonClassName, showName = false }: {
  readonly active: boolean
  readonly onActiveChange: (active: boolean) => void
  readonly buttonClassName: string
  /** 그림 옆에 이름을 붙인다 */
  readonly showName?: boolean
}) {
  const [, setTool] = useHighlightTool()
  return (
    <div className="pane-highlighter" role="group" aria-label={t('형광펜')}>
      <button
        type="button"
        className={`${buttonClassName}${showName ? ' tb-named' : ''}${active ? ' toolbar-tool-btn-active tb-current' : ''}`}
        aria-label={t('형광펜')}
        title={t('형광펜')}
        aria-pressed={active}
        onClick={(event) => {
          event.currentTarget.blur()
          if (active) setTool({ erase: false })
          onActiveChange(!active)
        }}
      >
        <LiveHighlighterIcon size={17} />
        {showName ? <span className="tb-name">{t('형광펜')}</span> : null}
      </button>
    </div>
  )
}

/** 형광펜 서식 띠: 색 넷 + 형광펜 지우개 */
export function HighlighterStrip({ onDone }: { readonly onDone: () => void }) {
  const [tool, setTool] = useHighlightTool()
  const colors = useHighlightColors()
  return (
    <DocFormatStrip
      icon={<LiveHighlighterIcon size={18} />}
      label={t('형광펜')}
      onClose={() => { setTool({ erase: false }); onDone() }}
      hint={tool.erase ? t('형광펜을 누르면 지웁니다') : t('글을 끌면 칠합니다')}
    >
      <span className="doc-strip-swatches" role="group" aria-label={t('형광펜 색상')}>
        {colors.map(({ id: value }) => (
          <button
            key={value}
            type="button"
            data-hl={value}
            className={`doc-strip-swatch${!tool.erase && tool.color === value ? ' doc-strip-swatch-on' : ''}`}
            aria-label={t('{color} 형광펜', { color: highlightColorLabel(colors, value) })}
            title={highlightColorLabel(colors, value)}
            aria-pressed={!tool.erase && tool.color === value}
            onClick={() => setTool({ color: value, erase: false })}
          />
        ))}
      </span>
      <StripSep />
      <StripToggle on={tool.erase} label={t('형광펜 지우개')} onChange={(erase) => setTool({ erase })}>
        <EraserIcon size={18} />
      </StripToggle>
    </DocFormatStrip>
  )
}
