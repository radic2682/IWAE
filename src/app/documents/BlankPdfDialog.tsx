import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { FileDashed, X } from '@phosphor-icons/react'
import { t } from '../../i18n'
import { errorText } from '../../core/errorText'
import { cleanEntryName } from '../../bridge/vaultFiles'
import { useFocusTrap } from '../../ui/useFocusTrap'
import '../../ui/bibliography-dialog.css'
import '../../ui/blank-pdf.css'

/** 자주 쓰는 쪽 크기. mm, 세로 기준(폭 ≤ 높이)이고 「화면 16:9」만 본래 가로다 */
export interface BlankPdfPreset {
  readonly id: string
  readonly label: string
  readonly width: number
  readonly height: number
}

export const BLANK_PDF_PRESETS: readonly BlankPdfPreset[] = [
  { id: 'a4', label: 'A4', width: 210, height: 297 },
  { id: 'a5', label: 'A5', width: 148, height: 210 },
  { id: 'b5', label: 'B5', width: 182, height: 257 },
  { id: 'letter', label: 'Letter', width: 216, height: 279 },
  { id: 'screen', label: '화면 16:9', width: 338.7, height: 190.5 },
  { id: 'square', label: '정사각', width: 210, height: 210 },
]

/** 직접 입력 한 변의 범위(mm)와 쪽 수 범위 */
export const BLANK_PDF_MIN_MM = 50
export const BLANK_PDF_MAX_MM = 1000
export const BLANK_PDF_MIN_PAGES = 1
export const BLANK_PDF_MAX_PAGES = 200

/** mm → PDF 포인트(1/72 인치) */
export function mmToPoints(mm: number): number {
  return (mm * 72) / 25.4
}

/** 같은 폴더에 이미 있는 PDF 파일 이름들(확장자 포함 여부 무관, 대소문자 무관)과 겹치지 않는 처음 이름: 「제목 없는 PDF」, 「제목 없는 PDF 2」… */
export function nextBlankPdfName(existingFileNames: readonly string[], base = t('제목 없는 PDF')): string {
  const taken = takenNames(existingFileNames)
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n += 1) {
    const candidate = `${base} ${n}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

function takenNames(existingFileNames: readonly string[]): Set<string> {
  return new Set(existingFileNames.map((name) => name.replace(/\.pdf$/iu, '').toLowerCase()))
}

/** 입력한 이름 → 파일 이름(확장자 .pdf 는 떼어 낸다). 올바르지 않으면 오류를 던진다 */
function cleanPdfName(name: string): string {
  return cleanEntryName(name.trim().replace(/\.pdf$/iu, ''))
}

/** mm 숫자를 보기 좋게(338.7 · 210) */
export function formatMm(value: number): string {
  return String(Math.round(value * 10) / 10)
}

export interface BlankPdfSpec {
  /** 확장자 없는 파일 이름 */
  readonly name: string
  readonly widthPt: number
  readonly heightPt: number
  readonly pages: number
}

interface BlankPdfDialogProps {
  /** 만들 폴더('' = Vault 맨 위). 화면에 위치로 보인다 */
  readonly folderPath: string
  /** 그 폴더에 이미 있는 PDF 파일 이름들 */
  readonly existingNames: readonly string[]
  readonly onCreate: (spec: BlankPdfSpec & { readonly folderPath: string }) => Promise<void>
  readonly onClose: () => void
}

type PresetId = BlankPdfPreset['id'] | 'custom'

/** 빈 PDF 만들기: 이름·크기·방향·쪽 수를 고른다. 만들면 Vault 의 그 폴더에 PDF 가 생기고 탭으로 열린다 */
export function BlankPdfDialog({ folderPath, existingNames, onCreate, onClose }: BlankPdfDialogProps) {
  const [name, setName] = useState(() => nextBlankPdfName(existingNames))
  const [presetId, setPresetId] = useState<PresetId>('a4')
  // 직접 입력 칸(글자 그대로 둔다 — 치는 도중의 빈 칸·소수점을 지우지 않게)
  const [customWidth, setCustomWidth] = useState('210')
  const [customHeight, setCustomHeight] = useState('297')
  const [landscape, setLandscape] = useState(false)
  const [pagesText, setPagesText] = useState('1')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  useFocusTrap(dialogRef)
  useEffect(() => {
    const input = nameRef.current
    if (input === null) return
    input.focus()
    input.select()
  }, [])

  const preset = BLANK_PDF_PRESETS.find((item) => item.id === presetId)
  const custom = preset === undefined
  // 지금 고른 크기(mm). 프리셋은 세로 기준 크기를 방향에 맞춰 놓고, 직접 입력은 친 값 그대로다
  const size = (() => {
    if (custom) return { width: Number(customWidth), height: Number(customHeight) }
    const short = Math.min(preset.width, preset.height)
    const long = Math.max(preset.width, preset.height)
    return landscape ? { width: long, height: short } : { width: short, height: long }
  })()
  const sizeProblem = custom && !(inRange(size.width) && inRange(size.height))
    ? t('직접 입력한 크기는 {min}에서 {max} mm 사이여야 합니다', { min: BLANK_PDF_MIN_MM, max: BLANK_PDF_MAX_MM })
    : null
  const pages = Number(pagesText)
  const pagesProblem = pagesText.trim() === '' || !Number.isInteger(pages) || pages < BLANK_PDF_MIN_PAGES || pages > BLANK_PDF_MAX_PAGES
    ? t('쪽 수는 {min}에서 {max} 사이의 정수여야 합니다', { min: BLANK_PDF_MIN_PAGES, max: BLANK_PDF_MAX_PAGES })
    : null
  const square = !custom && preset.width === preset.height
  // 직접 입력은 가로가 더 길면 가로다
  const isLandscape = custom ? size.width > size.height : landscape
  const valid = sizeProblem === null && pagesProblem === null && name.trim() !== ''

  const choosePreset = (next: PresetId) => {
    setPresetId(next)
    setError(null)
    // 화면 16:9 는 본래 가로, 다른 프리셋으로 옮기면 세로로 돌아온다(직접 입력은 지금 크기를 이어 간다)
    if (next === 'custom') {
      setCustomWidth(formatMm(size.width))
      setCustomHeight(formatMm(size.height))
      return
    }
    const chosen = BLANK_PDF_PRESETS.find((item) => item.id === next)!
    setLandscape(chosen.width > chosen.height)
  }
  const setOrientation = (wantLandscape: boolean) => {
    if (square || wantLandscape === isLandscape) return
    if (custom) {
      // 직접 입력: 폭과 높이를 맞바꾼다
      setCustomWidth(customHeight)
      setCustomHeight(customWidth)
    } else {
      setLandscape(wantLandscape)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    let fileName: string
    try {
      fileName = cleanPdfName(name)
    } catch (cause) {
      setError(errorText(cause))
      nameRef.current?.focus()
      return
    }
    if (fileName === '') {
      setError(t('이름을 입력하세요.'))
      nameRef.current?.focus()
      return
    }
    // 다시 확인한다: 창을 연 뒤에 같은 이름이 생겼을 수 있다
    if (takenNames(existingNames).has(fileName.toLowerCase())) {
      setError(t('같은 이름의 PDF가 이미 있습니다. 다른 이름을 쓰세요.'))
      nameRef.current?.focus()
      return
    }
    if (sizeProblem !== null || pagesProblem !== null) return
    setBusy(true)
    setError(null)
    try {
      await onCreate({ folderPath, name: fileName, widthPt: mmToPoints(size.width), heightPt: mmToPoints(size.height), pages })
      onClose()
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }

  // 미리보기 상자: 긴 변이 96px
  const longSide = Math.max(size.width, size.height)
  const previewScale = Number.isFinite(longSide) && longSide > 0 ? 96 / longSide : 0
  const previewWidth = inRange(size.width) || !custom ? Math.max(Math.round(size.width * previewScale), 6) : 6
  const previewHeight = inRange(size.height) || !custom ? Math.max(Math.round(size.height * previewScale), 6) : 6

  return createPortal(
    <div className="bib-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <form
        ref={dialogRef}
        className="bib-dialog blank-pdf-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('빈 PDF 만들기')}
        onSubmit={(event) => void submit(event)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          if (!busy) onClose()
        }}
      >
        <header className="bib-dialog-head">
          <FileDashed size={16} aria-hidden="true" />
          <h2 className="bib-dialog-title">{t('빈 PDF 만들기')} <small>{folderPath === '' ? t('Vault 맨 위') : folderPath.split('/').join(' / ')}</small></h2>
          <button type="button" className="bib-dialog-close" aria-label={t('닫기')} onClick={onClose} disabled={busy}><X size={14} aria-hidden="true" /></button>
        </header>

        <label>
          <span>{t('이름')}</span>
          <input
            ref={nameRef}
            aria-label={t('이름')}
            value={name}
            spellCheck={false}
            disabled={busy}
            onChange={(event) => { setName(event.target.value); setError(null) }}
          />
        </label>

        <div className="blank-pdf-block" role="group" aria-labelledby="blank-pdf-size-label">
          <span id="blank-pdf-size-label" className="blank-pdf-label">{t('크기')}</span>
          <div className="blank-pdf-presets" role="radiogroup" aria-label={t('크기')}>
            {[...BLANK_PDF_PRESETS.map((item) => ({ id: item.id as PresetId, label: item.id === 'screen' ? t('화면 16:9') : item.id === 'square' ? t('정사각') : item.label })), { id: 'custom' as PresetId, label: t('직접 입력') }].map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={presetId === item.id}
                className={`blank-pdf-chip${presetId === item.id ? ' blank-pdf-chip-on' : ''}`}
                disabled={busy}
                onClick={() => choosePreset(item.id)}
              >{item.label}</button>
            ))}
          </div>
        </div>

        {custom ? (
          <div className="bib-dialog-row blank-pdf-custom">
            <label>
              <span>{t('폭 (mm)')}</span>
              <input aria-label={t('폭 (mm)')} inputMode="decimal" value={customWidth} disabled={busy} onChange={(event) => setCustomWidth(event.target.value)} />
            </label>
            <label>
              <span>{t('높이 (mm)')}</span>
              <input aria-label={t('높이 (mm)')} inputMode="decimal" value={customHeight} disabled={busy} onChange={(event) => setCustomHeight(event.target.value)} />
            </label>
          </div>
        ) : null}

        <div className="blank-pdf-row">
          {/* 방향·쪽 수는 위아래로 쌓아 오른쪽 미리보기와 높이를 맞춘다 */}
          <div className="blank-pdf-options">
          <div className="blank-pdf-block">
            <span className="blank-pdf-label">{t('방향')}</span>
            <div className="blank-pdf-segment" role="radiogroup" aria-label={t('방향')}>
              <button type="button" role="radio" aria-checked={!isLandscape} disabled={square || busy} className={`blank-pdf-seg${!isLandscape ? ' blank-pdf-seg-on' : ''}`} onClick={() => setOrientation(false)}>{t('세로')}</button>
              <button type="button" role="radio" aria-checked={isLandscape} disabled={square || busy} className={`blank-pdf-seg${isLandscape ? ' blank-pdf-seg-on' : ''}`} onClick={() => setOrientation(true)}>{t('가로')}</button>
            </div>
          </div>
          <label className="blank-pdf-pages">
            <span>{t('쪽 수')}</span>
            <input
              type="number"
              min={BLANK_PDF_MIN_PAGES}
              max={BLANK_PDF_MAX_PAGES}
              aria-label={t('쪽 수')}
              value={pagesText}
              disabled={busy}
              onChange={(event) => setPagesText(event.target.value)}
            />
          </label>
          </div>
          <div className="blank-pdf-preview" aria-hidden="false">
            <div className="blank-pdf-sheet-wrap">
              <div className="blank-pdf-sheet" data-testid="blank-pdf-preview" style={{ width: `${previewWidth}px`, height: `${previewHeight}px` }} />
            </div>
            <span className="blank-pdf-dims">{Number.isFinite(size.width) && Number.isFinite(size.height) ? `${formatMm(size.width)} × ${formatMm(size.height)} mm` : '–'}</span>
          </div>
        </div>

        {sizeProblem !== null || pagesProblem !== null ? <p className="bib-dialog-error" role="alert">{sizeProblem ?? pagesProblem}</p> : null}
        {error !== null ? <p className="bib-dialog-error" role="alert">{error}</p> : null}

        <div className="bib-dialog-actions">
          <span className="bib-dialog-spacer" />
          <button type="button" onClick={onClose} disabled={busy}>{t('취소')}</button>
          <button type="submit" className="bib-dialog-primary" disabled={busy || !valid}>{busy ? t('만드는 중…') : t('만들기')}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

function inRange(value: number): boolean {
  return Number.isFinite(value) && value >= BLANK_PDF_MIN_MM && value <= BLANK_PDF_MAX_MM
}
