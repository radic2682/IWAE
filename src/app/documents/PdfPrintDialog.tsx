import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CaretLeft, CaretRight, FilePdf, Printer, X } from '@phosphor-icons/react'
import { listPrinters, pickPrintPdfPath, printerAbility, type PrintDuplex, type PrinterAbility, type PrinterList } from '../../bridge/print'
import { pageImageUrl, type PdfDocMeta } from '../../bridge/pdf'
import { errorText } from '../../core/errorText'
import { parsePageRange } from '../../core/printRange'
import { t } from '../../i18n'
import { Select } from '../../ui/Select'
import { useEscapeToClose } from '../../ui/useEscapeToClose'
import { useFocusTrap } from '../../ui/useFocusTrap'
import { useStableCallback } from '../../ui/useStableCallback'
import { announceAction } from '../actionFeedback'
import {
  closeMarkdownPreview, loadPrintImages, openMarkdownPreview, printedSheet, printMarkdown, printPdfPages, printSheet, readPrintDevice, readPrintOptions,
  writePrintDevice, writePrintOptions, type PrintExtras, type PrintOptions, type PrintOrientation, type PrintPaper, type PrintTarget,
} from './pdfPrint'

/** 찍을 문서. Markdown 은 찍어 봐야 장수를 알아서 미리보기 PDF 를 만들어 보인다 */
export type PrintSource =
  | { readonly kind: 'pdf'; readonly docId: string; readonly pageCount: number; /** 지금 보는 쪽(1-기반) */ readonly page: number; readonly extras: PrintExtras }
  | { readonly kind: 'markdown'; readonly html: string }

interface PdfPrintDialogProps {
  readonly source: PrintSource
  readonly title: string
  readonly onClose: () => void
}

type Scope = 'all' | 'current' | 'range'

/** 프린터 목록에서 「PDF로 저장」의 값. 프린터 이름에는 줄바꿈이 들 수 없어 겹치지 않는다 */
const SAVE_AS_PDF = '\n'
const PAPERS: readonly PrintPaper[] = ['A4', 'Letter', 'A3']
const MARGIN_PRESETS: readonly { readonly label: string; readonly mm: number }[] = [
  { label: '없음', mm: 0 },
  { label: '좁게', mm: 5 },
  { label: '보통', mm: 10 },
  { label: '넓게', mm: 20 },
]
/** 미리보기 종이가 들어가는 칸(px) */
const PREVIEW_BOX = { width: 280, height: 372 }
const PX_PER_MM = 96 / 25.4
const PREVIEW_IMAGE_WIDTH = 900
const ANY_PRINTER: PrinterAbility = { papers: PAPERS, color: true, duplex: true }

/**
 * 인쇄 창. 왼쪽은 종이에 찍힐 모습 그대로의 미리보기, 오른쪽은 프린터와 종이 설정이다.
 * 「인쇄」를 누르면 다른 창 없이 바로 프린터로 간다. 바로 보낼 수 없는 운영체제에서는 프린터 칸 없이 시스템 인쇄 창으로 넘긴다.
 */
export function PdfPrintDialog({ source, title, onClose }: PdfPrintDialogProps) {
  const [printers, setPrinters] = useState<PrinterList | null>(null)
  const [device, setDevice] = useState(readPrintDevice)
  const [ability, setAbility] = useState<PrinterAbility>(ANY_PRINTER)
  const [scope, setScope] = useState<Scope>('all')
  const [typedRange, setTypedRange] = useState<string | null>(null)
  const [saved, setSaved] = useState<PrintOptions>(readPrintOptions)
  const [copies, setCopies] = useState('1')
  const [preview, setPreview] = useState<PdfDocMeta | null>(null)
  const [shown, setShown] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLElement | null>(null)
  useFocusTrap(dialogRef)
  const close = () => { if (!busy) onClose() }
  useEscapeToClose(true, close)

  useEffect(() => {
    let live = true
    listPrinters()
      .then((list) => { if (live) setPrinters(list) })
      // 목록을 못 읽어도 PDF 로는 저장할 수 있다
      .catch((cause: unknown) => { if (live) { setPrinters({ supported: true, printers: [] }); setError(errorText(cause)) } })
    return () => { live = false }
  }, [])

  const direct = printers?.supported !== false
  const names = printers?.printers ?? []
  // 지난번에 고른 프린터, 없어졌으면 기본 프린터(목록 맨 앞)
  const chosen = device.name === SAVE_AS_PDF || names.some((item) => item.name === device.name) ? device.name! : names[0]?.name ?? SAVE_AS_PDF
  const toPdf = direct && chosen === SAVE_AS_PDF
  const printerName = printers === null || !direct || toPdf ? null : chosen
  useEffect(() => {
    setAbility(ANY_PRINTER)
    if (printerName === null) return undefined
    let live = true
    printerAbility(printerName).then((value) => { if (live) setAbility(value) }).catch(() => undefined)
    return () => { live = false }
  }, [printerName])

  // 고른 용지를 못 쓰는 프린터면 쓸 수 있는 첫 용지로 찍는다(고른 값은 그대로 기억한다)
  const paper = ability.papers.includes(saved.paper) ? saved.paper : PAPERS.find((item) => ability.papers.includes(item)) ?? saved.paper
  const { marginMm, orientation } = saved
  const options = useMemo<PrintOptions>(() => ({ marginMm, orientation, paper }), [marginMm, orientation, paper])
  const setOption = (patch: Partial<PrintOptions>) => setSaved((current) => ({ ...current, ...patch }))

  const html = source.kind === 'markdown' ? source.html : null
  // Markdown 미리보기: 설정을 바꿀 때마다 실제로 한 번 찍어 본다. 새것이 뜰 때까지 앞의 것을 둔다
  const printersReady = printers !== null
  useEffect(() => {
    if (html === null || !direct || !printersReady) return undefined
    let live = true
    const timer = window.setTimeout(() => {
      openMarkdownPreview(title, html, options)
        .then((meta) => {
          if (!live) { closeMarkdownPreview(meta.docId); return }
          setPreview(meta)
          setError(null)
        })
        .catch((cause: unknown) => { if (live) setError(errorText(cause)) })
    }, 120)
    return () => { live = false; window.clearTimeout(timer) }
  }, [direct, html, options, printersReady, title])
  const previewId = preview?.docId
  useEffect(() => (previewId === undefined ? undefined : () => closeMarkdownPreview(previewId)), [previewId])

  const pageCount = source.kind === 'pdf' ? source.pageCount : preview?.pageCount ?? 0
  const current = source.kind === 'pdf' ? source.page : 1
  const rangeText = typedRange ?? (source.kind === 'pdf' ? `${current}-${Math.min(current + 4, pageCount)}` : '1-')
  const ranged = useMemo(() => parsePageRange(rangeText, pageCount), [pageCount, rangeText])
  const pages = useMemo(
    () => (scope === 'all' ? Array.from({ length: pageCount }, (_, index) => index) : scope === 'current' ? [current - 1] : ranged),
    [current, pageCount, ranged, scope],
  )
  const count = pages?.length ?? 0
  const shownIndex = Math.min(shown, Math.max(count - 1, 0))
  const shownPage = pages?.[shownIndex] ?? null
  const rangeWrong = scope === 'range' && ranged === null && pageCount > 0
  // 쓰는 법은 맞는데 그런 쪽이 없다
  const rangeBeyond = rangeWrong && parsePageRange(rangeText, 99_999) !== null

  const copyCount = /^\d{1,3}$/u.test(copies.trim()) ? Number(copies) : 0
  const copiesWrong = printerName !== null && copyCount < 1
  const color = device.color && ability.color
  const duplex: PrintDuplex = ability.duplex ? device.duplex : 'off'
  const paperCount = (duplex === 'off' ? count : Math.ceil(count / 2)) * Math.max(copyCount, 1)
  const canPrint = printers !== null && count > 0 && !copiesWrong && !busy

  const print = useStableCallback(async () => {
    if (!canPrint || pages === null) return
    setError(null)
    setBusy(true)
    try {
      let target: PrintTarget = { kind: 'system' }
      if (toPdf) {
        const path = await pickPrintPdfPath(title)
        if (path === null) return
        target = { kind: 'pdf', path }
      } else if (printerName !== null) {
        target = { kind: 'printer', name: printerName, copies: copyCount, color, duplex }
      }
      writePrintOptions(saved)
      if (direct) writePrintDevice({ ...device, name: chosen })
      if (source.kind === 'pdf') await printPdfPages(source.docId, pages, title, options, target, source.extras)
      else await printMarkdown(title, source.html, options, target, scope === 'all' ? null : pages)
      if (target.kind === 'pdf') announceAction(t('PDF로 저장했습니다'))
      else if (target.kind === 'printer') announceAction(t('프린터로 보냈습니다'))
      onClose()
    } catch (cause) {
      setError(t('인쇄하지 못했습니다: {error}', { error: errorText(cause) }))
    } finally {
      setBusy(false)
    }
  })
  // 창 안에 포커스가 없어도 Enter 로 인쇄한다. 단추 위의 Enter 는 그 단추를 누른다
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.isComposing || event.defaultPrevented || event.target instanceof HTMLButtonElement) return
      event.preventDefault()
      void print()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [print])

  const segments = <T extends string | number>(label: string, value: T | null, items: readonly (readonly [T, string, boolean?])[], pick: (value: T) => void) => (
    <div className="pdf-print-segments" role="radiogroup" aria-label={label}>
      {items.map(([item, text, disabled]) => (
        <button key={item} type="button" role="radio" aria-checked={value === item} disabled={disabled === true} onClick={() => pick(item)}>{text}</button>
      ))}
    </div>
  )
  const row = (label: string, control: React.ReactNode) => (
    <div className="pdf-print-row"><span className="pdf-print-label">{label}</span><div className="pdf-print-control">{control}</div></div>
  )

  return (
    <div className="pdf-print-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
      <section ref={dialogRef} className="pdf-print-dialog" role="dialog" aria-modal="true" aria-label={t('인쇄')} aria-busy={busy}>
        <header>
          <h2>{t('인쇄')}</h2>
          <button type="button" className="pdf-print-close" aria-label={t('인쇄 닫기')} onClick={close}><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="pdf-print-body">
          {source.kind === 'markdown' && !direct ? null : (
            <figure className="pdf-print-preview" aria-label={t('인쇄 미리보기')}>
              <div className="pdf-print-stage">
                {shownPage === null ? null : source.kind === 'pdf'
                  ? <PaperPreview source={source} page={shownPage} options={options} firstPage={pages?.[0] ?? 0} gray={!color && printerName !== null} />
                  : preview === null ? null : <MadePreview meta={preview} page={shownPage} gray={!color && printerName !== null} />}
              </div>
              <figcaption className="pdf-print-pager">
                <button type="button" aria-label={t('이전 장')} disabled={shownIndex <= 0} onClick={() => setShown(shownIndex - 1)}><CaretLeft size={14} aria-hidden="true" /></button>
                <span aria-live="polite">{count === 0 ? '–' : `${shownIndex + 1} / ${count}`}</span>
                <button type="button" aria-label={t('다음 장')} disabled={shownIndex >= count - 1} onClick={() => setShown(shownIndex + 1)}><CaretRight size={14} aria-hidden="true" /></button>
              </figcaption>
            </figure>
          )}
          <fieldset className="pdf-print-options" disabled={busy}>
            {direct ? row(t('프린터'), (
              <Select
                ariaLabel={t('프린터')}
                value={printers === null ? '' : chosen}
                disabled={printers === null || busy}
                options={[...names.map((item) => ({ value: item.name, label: item.name })), { value: SAVE_AS_PDF, label: t('PDF로 저장') }]}
                onChange={(name) => setDevice((now) => ({ ...now, name }))}
              />
            )) : null}
            {row(t('쪽'), (
              <>
                {segments<Scope>(t('쪽'), scope, [
                  ['all', t('전체')],
                  ...(source.kind === 'pdf' ? [['current', t('지금 쪽')] as const] : []),
                  ['range', t('직접 입력')],
                ], (value) => { setScope(value); setShown(0) })}
                {scope === 'range' ? (
                  <input
                    type="text"
                    className="pdf-print-range"
                    aria-label={t('인쇄할 쪽')}
                    aria-invalid={rangeWrong}
                    value={rangeText}
                    placeholder="1-5, 8, 10-"
                    autoFocus
                    onChange={(event) => { setTypedRange(event.target.value); setShown(0) }}
                  />
                ) : null}
                {rangeWrong ? <p className="pdf-print-error" role="alert">{rangeBeyond ? t('이 문서는 {count}쪽까지 있습니다', { count: pageCount }) : t('쪽 번호를 1-5, 8처럼 입력하세요')}</p> : null}
              </>
            ))}
            {printerName === null ? null : row(t('매수'), (
              <input
                type="number"
                className="pdf-print-number"
                min={1}
                max={999}
                aria-label={t('매수')}
                aria-invalid={copiesWrong}
                value={copies}
                onChange={(event) => setCopies(event.target.value)}
              />
            ))}
            {row(t('용지'), segments<PrintPaper>(t('용지'), paper, PAPERS.map((item) => [item, item, !ability.papers.includes(item)] as const), (value) => setOption({ paper: value })))}
            {row(t('방향'), segments<PrintOrientation>(
              t('방향'),
              source.kind === 'markdown' && orientation === 'auto' ? 'portrait' : orientation,
              [...(source.kind === 'pdf' ? [['auto', t('자동')] as const] : []), ['portrait', t('세로')], ['landscape', t('가로')]],
              (value) => setOption({ orientation: value }),
            ))}
            {row(t('여백'), (
              <div className="pdf-print-margin">
                {segments<number>(t('여백'), marginMm, MARGIN_PRESETS.map((preset) => [preset.mm, t(preset.label)] as const), (value) => setOption({ marginMm: value }))}
                <label>
                  <input
                    type="number"
                    className="pdf-print-number"
                    min={0}
                    max={40}
                    aria-label={t('여백 mm')}
                    value={marginMm}
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) setOption({ marginMm: Math.min(Math.max(Math.round(value), 0), 40) })
                    }}
                  />
                  mm
                </label>
              </div>
            ))}
            {printerName !== null && ability.color ? row(t('색'), segments(t('색'), color ? 'color' : 'gray', [['color', t('컬러')], ['gray', t('흑백')]], (value) => setDevice((now) => ({ ...now, color: value === 'color' })))) : null}
            {printerName !== null && ability.duplex ? row(t('양면'), segments<PrintDuplex>(t('양면'), duplex, [['off', t('단면')], ['longEdge', t('긴 변 넘김')], ['shortEdge', t('짧은 변 넘김')]], (value) => setDevice((now) => ({ ...now, duplex: value })))) : null}
          </fieldset>
        </div>
        <footer>
          <span className={error === null ? 'pdf-print-hint' : 'pdf-print-hint pdf-print-error'} role={error === null ? undefined : 'alert'}>
            {error ?? (!direct ? t('프린터는 다음 창에서 고릅니다') : printerName !== null && count > 0 && !copiesWrong ? t('종이 {count}장', { count: paperCount }) : '')}
          </span>
          <button type="button" onClick={close} disabled={busy}>{t('취소')}</button>
          <button type="button" className="pdf-print-go" disabled={!canPrint} autoFocus onClick={() => void print()}>
            {toPdf ? <FilePdf size={15} aria-hidden="true" /> : <Printer size={15} aria-hidden="true" />}
            {busy ? (toPdf ? t('저장 중…') : t('보내는 중…')) : toPdf ? t('저장') : t('인쇄')}
          </button>
        </footer>
      </section>
    </div>
  )
}

const fitScale = (width: number, height: number) => Math.min(PREVIEW_BOX.width / width, PREVIEW_BOX.height / height)

/** PDF 쪽: 종이에 찍을 요소를 그대로 만들어 화면 크기로 줄여 보인다(글 상자·선·가리기까지 같다) */
function PaperPreview({ source, page, firstPage, options, gray }: {
  readonly source: Extract<PrintSource, { kind: 'pdf' }>
  readonly page: number
  /** 용지 방향을 정하는 첫 쪽 */
  readonly firstPage: number
  readonly options: PrintOptions
  readonly gray: boolean
}) {
  const areaRef = useRef<HTMLDivElement | null>(null)
  const { docId, extras } = source
  const sheet = useMemo(() => printSheet(options, extras.pageSizes[firstPage]), [extras.pageSizes, firstPage, options])
  const scale = fitScale(sheet.widthMm, sheet.heightMm)
  useLayoutEffect(() => {
    const area = areaRef.current
    if (area === null) return undefined
    let live = true
    const draw = (urls: ReadonlyMap<string, string>) => {
      const paper = printedSheet(docId, page, sheet, extras, urls, PREVIEW_IMAGE_WIDTH)
      paper.style.transform = `scale(${scale / PX_PER_MM})`
      area.replaceChildren(paper)
    }
    draw(new Map())
    if (extras.overlays.some((item) => item.kind === 'image' && item.page === page)) void loadPrintImages([page], extras).then((urls) => { if (live) draw(urls) })
    return () => { live = false }
  }, [docId, extras, page, scale, sheet])
  return (
    <div className={gray ? 'pdf-print-paper pdf-print-gray' : 'pdf-print-paper'} style={{ width: `${sheet.widthMm * scale}px`, height: `${sheet.heightMm * scale}px`, padding: `${sheet.marginMm * scale}px` }}>
      <div ref={areaRef} className="pdf-print-area" />
    </div>
  )
}

/** Markdown: 만들어 둔 미리보기 PDF 의 한 장 */
function MadePreview({ meta, page, gray }: { readonly meta: PdfDocMeta; readonly page: number; readonly gray: boolean }) {
  const [width, height] = meta.pageSizes[page] ?? [595, 842]
  const scale = fitScale(width, height)
  return (
    <div className={gray ? 'pdf-print-paper pdf-print-gray' : 'pdf-print-paper'} style={{ width: `${width * scale}px`, height: `${height * scale}px` }}>
      <img key={`${meta.docId}-${page}`} src={pageImageUrl(meta.docId, page, PREVIEW_IMAGE_WIDTH)} alt="" />
    </div>
  )
}
