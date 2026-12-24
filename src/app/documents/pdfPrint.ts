import { pageImageUrl, type PdfDocMeta } from '../../bridge/pdf'
import { clearPrintPreviews, openPrintPreview, printWindow, printWindowToPdf, type PrintDuplex, type PrintSheet } from '../../bridge/print'
import { dashArray, dashOf, inkPath, isRedaction, textFillColor, type PdfImageBox, type PdfLine, type PdfOverlay, type PdfShape, type PdfTextBox } from '../../core/pdfOverlays'
import { clipOverlaysToPages } from '../../core/marginWriting'
import { overlayFontCss, PRINT_DEFAULT_FONT_CSS } from '../../core/overlayFonts'
import { addTransientSheet, restoreDocumentStyles } from '../runtimeStyle'
import { markdownThemeVars } from '../../core/markdownTheme'

/** 인쇄용 쪽 그림 폭(px). A4·Letter 를 약 200dpi 로 */
const PRINT_WIDTH = 1700

export type PrintOrientation = 'auto' | 'portrait' | 'landscape'
export type PrintPaper = 'A4' | 'Letter' | 'A3'

/** 종이를 보낼 곳. system 은 바로 보낼 수 없는 운영체제에서 쓰는 시스템 인쇄 창이다 */
export type PrintTarget =
  | { readonly kind: 'printer'; readonly name: string; readonly copies: number; readonly color: boolean; readonly duplex: PrintDuplex }
  | { readonly kind: 'pdf'; readonly path: string }
  | { readonly kind: 'system' }

/** 용지 크기(mm, 세로 기준 폭 × 높이) */
export const PAPER_SIZES_MM: Readonly<Record<PrintPaper, readonly [number, number]>> = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  A3: [297, 420],
}

export interface PrintOptions {
  /** 위·아래·왼쪽·오른쪽 모두 같은 여백(mm) */
  readonly marginMm: number
  /** auto = 첫 쪽 모양(가로가 길면 가로)을 따른다 */
  readonly orientation: PrintOrientation
  /** 용지. 여백을 네 방향 똑같이 맞추려면 앱이 용지 크기를 알아야 한다 */
  readonly paper: PrintPaper
}

export const DEFAULT_PRINT_OPTIONS: PrintOptions = { marginMm: 10, orientation: 'auto', paper: 'A4' }
const PRINT_OPTIONS_KEY = 'iwae:print-options:v1'

export function readPrintOptions(): PrintOptions {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(PRINT_OPTIONS_KEY) ?? 'null')
    if (raw === null || typeof raw !== 'object') return DEFAULT_PRINT_OPTIONS
    const value = raw as Partial<PrintOptions>
    return {
      marginMm: typeof value.marginMm === 'number' && value.marginMm >= 0 && value.marginMm <= 40 ? value.marginMm : DEFAULT_PRINT_OPTIONS.marginMm,
      orientation: value.orientation === 'portrait' || value.orientation === 'landscape' ? value.orientation : 'auto',
      paper: value.paper === 'Letter' || value.paper === 'A3' ? value.paper : 'A4',
    }
  } catch {
    return DEFAULT_PRINT_OPTIONS
  }
}

export function writePrintOptions(options: PrintOptions): void {
  try { window.localStorage.setItem(PRINT_OPTIONS_KEY, JSON.stringify(options)) } catch { /* 이번 실행에만 */ }
}

/** 지난번에 쓴 프린터와 색·양면. name 이 null 이면 기본 프린터 */
export interface PrintDevice {
  readonly name: string | null
  readonly color: boolean
  readonly duplex: PrintDuplex
}

const PRINT_DEVICE_KEY = 'iwae:print-device:v1'

export function readPrintDevice(): PrintDevice {
  try {
    const value = JSON.parse(window.localStorage.getItem(PRINT_DEVICE_KEY) ?? 'null') as Partial<PrintDevice> | null
    return {
      name: typeof value?.name === 'string' ? value.name : null,
      color: value?.color !== false,
      duplex: value?.duplex === 'longEdge' || value?.duplex === 'shortEdge' ? value.duplex : 'off',
    }
  } catch {
    return { name: null, color: true, duplex: 'off' }
  }
}

export function writePrintDevice(device: PrintDevice): void {
  try { window.localStorage.setItem(PRINT_DEVICE_KEY, JSON.stringify(device)) } catch { /* 이번 실행에만 */ }
}

/** 실제로 쓸 용지 방향. auto 면 쪽 크기(폭, 높이)로 정한다 */
export function resolveOrientation(orientation: PrintOrientation, pageSize: readonly [number, number] | undefined): 'portrait' | 'landscape' {
  if (orientation !== 'auto') return orientation
  return pageSize !== undefined && pageSize[0] > pageSize[1] ? 'landscape' : 'portrait'
}

/** 용지(방향 반영)의 폭·높이 mm */
export function paperSizeMm(paper: PrintPaper, orientation: 'portrait' | 'landscape'): readonly [number, number] {
  const [short, long] = PAPER_SIZES_MM[paper]
  return orientation === 'landscape' ? [long, short] : [short, long]
}

/** 종이 한 장(mm). 여백은 네 방향 모두 같고, 좁은 용지에서 여백끼리 만나지 않게 막는다 */
export function printSheet(options: PrintOptions, pageSize: readonly [number, number] | undefined): PrintSheet {
  const [widthMm, heightMm] = paperSizeMm(options.paper, resolveOrientation(options.orientation, pageSize))
  return { widthMm, heightMm, marginMm: Math.min(options.marginMm, Math.min(widthMm, heightMm) / 2 - 10) }
}

/** 찍을 장 번호(1부터) 목록 → "1-3,5" */
export function rangeText(pages: readonly number[]): string {
  const parts: string[] = []
  for (let index = 0; index < pages.length;) {
    let end = index
    while (pages[end + 1] === pages[end]! + 1) end += 1
    parts.push(end === index ? `${pages[index]! + 1}` : `${pages[index]! + 1}-${pages[end]! + 1}`)
    index = end + 1
  }
  return parts.join(',')
}

/** 쪽마다 크기와 PDF 위 편집(글 상자·선). 편집한 쪽에는 그 내용도 함께 찍는다 */
export interface PrintExtras {
  readonly pageSizes: readonly (readonly [number, number])[]
  readonly overlays: readonly PdfOverlay[]
  /** 그림 상자의 그림 파일 → 화면 주소(없으면 그림 상자는 찍지 않는다) */
  readonly loadImage?: (src: string) => Promise<string | null>
}

/** 고른 쪽의 그림 상자 그림을 읽어 둔다(같은 그림은 한 번만) */
export async function loadPrintImages(pages: readonly number[], extras: PrintExtras | undefined): Promise<ReadonlyMap<string, string>> {
  const urls = new Map<string, string>()
  if (extras?.loadImage === undefined) return urls
  const on = new Set(pages)
  const wanted = new Set(extras.overlays.flatMap((item) => (item.kind === 'image' && on.has(item.page) ? [item.src] : [])))
  await Promise.all([...wanted].map(async (src) => {
    const url = await extras.loadImage?.(src).catch(() => null)
    if (url != null) urls.set(src, url)
  }))
  return urls
}

/** 여백 안쪽만큼의 종이 칸에 쪽 하나를 비율 그대로 가운데 놓는다. 미리보기도 이것을 그대로 줄여 보인다 */
export function printedSheet(docId: string, page: number, sheet: PrintSheet, extras: PrintExtras | undefined, imageUrls: ReadonlyMap<string, string>, imageWidth = PRINT_WIDTH): HTMLElement {
  const element = document.createElement('div')
  element.className = 'iwae-print-sheet'
  const widthMm = sheet.widthMm - sheet.marginMm * 2
  // 0.5mm 덜어 반올림으로 빈 장이 끼지 않게 한다. 인쇄에서 vh 는 용지를 따르지 않아 mm 로 준다
  const heightMm = sheet.heightMm - sheet.marginMm * 2 - 0.5
  element.style.width = `${widthMm}mm`
  element.style.height = `${heightMm}mm`
  const image = document.createElement('img')
  image.alt = ''
  image.src = pageImageUrl(docId, page, imageWidth)
  // 여백 필기는 앱 안에서만 보인다: 쪽 밖은 찍지 않는다
  const onPage = clipOverlaysToPages(extras?.overlays.filter((item) => item.page === page) ?? [], extras?.pageSizes ?? [])
  const size = extras?.pageSizes[page]
  element.appendChild(onPage.length > 0 && size !== undefined && size[0] > 0 && size[1] > 0
    ? printedPageWithOverlays(image, onPage, size, widthMm, heightMm, imageUrls)
    : image)
  return element
}

/** 한 번에 하나만: 종이를 문서에 붙여 두고 찍는 일이라 겹치면 서로의 종이가 섞인다 */
let printQueue: Promise<unknown> = Promise.resolve()

/** 종이를 문서에 붙이고 `work` 가 끝날 때까지 둔다. 제목은 대기열의 작업 이름과 PDF 제목이 된다 */
function withPaper<T>(root: HTMLElement, sheet: PrintSheet, title: string, css: string, work: () => Promise<T>): Promise<T> {
  const run = async () => {
    root.classList.add('iwae-print-root')
    root.setAttribute('aria-hidden', 'true')
    // 용지·여백·바탕. 인쇄 동안만 넣는다. 바탕을 주지 않으면 어두운 테마에서 종이 여백이 검게 찍힌다
    const removeStyle = addTransientSheet(`@page { size: ${sheet.widthMm}mm ${sheet.heightMm}mm; margin: ${sheet.marginMm}mm; background: #fff; } ${css}`)
    document.body.appendChild(root)
    const previousTitle = document.title
    try {
      // 그림을 다 받기 전에는 보내지 않는다(빈 쪽이 찍히지 않게)
      await Promise.all([...root.querySelectorAll('img')].map((image) => image.decode?.().catch(() => undefined)))
      document.title = title
      document.documentElement.classList.add('iwae-printing')
      document.body.classList.add('iwae-printing')
      return await work()
    } finally {
      document.documentElement.classList.remove('iwae-printing')
      document.body.classList.remove('iwae-printing')
      document.title = previousTitle
      root.remove()
      removeStyle()
    }
  }
  const result = printQueue.then(run, run)
  printQueue = result.catch(() => undefined)
  return result
}

/** 시스템 인쇄 창을 띄우고 닫힐 때까지 기다린다. afterprint 를 주지 않는 환경도 있어 1분 뒤에는 끝난 것으로 본다 */
async function systemPrint(): Promise<void> {
  const closed = new Promise<void>((resolve) => {
    window.addEventListener('afterprint', () => resolve(), { once: true })
    window.setTimeout(resolve, 60_000)
  })
  await (window.print() as unknown)
  await closed
}

function send(target: PrintTarget, sheet: PrintSheet, ranges: string): Promise<void> {
  if (target.kind === 'system') return systemPrint()
  if (target.kind === 'pdf') return printWindowToPdf(target.path, sheet, ranges)
  return printWindow({ printer: target.name, copies: target.copies, color: target.color, duplex: target.duplex, sheet, ranges })
}

/** 고른 쪽(0-기반)을 그림으로 그려 한 장에 하나씩 찍는다 */
export async function printPdfPages(docId: string, pages: readonly number[], title: string, options: PrintOptions, target: PrintTarget, extras?: PrintExtras): Promise<void> {
  const sheet = printSheet(options, extras?.pageSizes[pages[0] ?? 0])
  const imageUrls = await loadPrintImages(pages, extras)
  const root = document.createElement('div')
  for (const page of pages) root.appendChild(printedSheet(docId, page, sheet, extras, imageUrls))
  await withPaper(root, sheet, title, '', () => send(target, sheet, ''))
}

/**
 * 인쇄할 쪽 그림 위에 글 상자·선을 얹은 묶음. 그림이 인쇄 칸 안에서 차지하는 크기(mm)를 계산해 그 크기의 상자 안에
 * 쪽 좌표(points)를 비율로 놓는다(글자 크기·선 굵기도 같은 비율로 줄이거나 늘린다).
 */
export function printedPageWithOverlays(
  image: HTMLImageElement,
  overlays: readonly PdfOverlay[],
  pageSize: readonly [number, number],
  sheetWidthMm: number,
  sheetHeightMm: number,
  /** 그림 상자의 그림 파일 → 화면 주소 */
  imageUrls: ReadonlyMap<string, string> = new Map(),
): HTMLElement {
  const [pageW, pageH] = pageSize
  const fitWidth = Math.min(sheetWidthMm, sheetHeightMm * (pageW / pageH))
  const fitHeight = fitWidth * (pageH / pageW)
  const mmPerPoint = fitWidth / pageW
  const wrap = document.createElement('div')
  wrap.className = 'iwae-print-page'
  wrap.style.width = `${fitWidth}mm`
  wrap.style.height = `${fitHeight}mm`
  image.className = 'iwae-print-page-image'
  wrap.appendChild(image)

  // 그림 상자는 선·글 상자보다 아래에 깐다(스크린샷 위에 표시한 것이 보이게)
  for (const item of overlays) {
    if (item.kind === 'image') {
      const url = imageUrls.get(item.src)
      if (url !== undefined) wrap.appendChild(printedImage(item, url, pageW, pageH))
    }
  }

  const svgNs = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNs, 'svg')
  svg.setAttribute('viewBox', `0 0 ${pageW} ${pageH}`)
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.setAttribute('class', 'iwae-print-lines')
  // 화면과 같은 차례: 도형 → 선 → 펜
  for (const item of overlays) if (item.kind === 'shape' && !isRedaction(item)) appendPrintedShape(svg, svgNs, item)
  for (const item of overlays) if (item.kind === 'line') appendPrintedLine(svg, svgNs, item)
  for (const item of overlays) {
    if (item.kind === 'ink') {
      const path = document.createElementNS(svgNs, 'path')
      path.setAttribute('d', inkPath(item.points))
      path.setAttribute('fill', 'none')
      path.setAttribute('stroke', item.color)
      path.setAttribute('stroke-width', String(item.width))
      path.setAttribute('stroke-linecap', 'round')
      path.setAttribute('stroke-linejoin', 'round')
      svg.appendChild(path)
    }
  }
  wrap.appendChild(svg)

  for (const item of overlays) {
    if (item.kind === 'text') wrap.appendChild(printedText(item, pageW, pageH, mmPerPoint))
  }

  // 가리기는 맨 위에 불투명하게: 종이에 가린 글·그림·글 상자가 비치면 안 된다
  const redactions = overlays.filter(isRedaction)
  if (redactions.length > 0) {
    const top = svg.cloneNode(false) as SVGElement
    for (const item of redactions) appendPrintedShape(top, svgNs, item)
    wrap.appendChild(top)
  }
  return wrap
}

function appendPrintedShape(svg: Element, ns: string, shape: PdfShape) {
  const element = document.createElementNS(ns, shape.shape === 'ellipse' ? 'ellipse' : 'rect')
  const set = (values: Readonly<Record<string, string | number>>) => {
    for (const [name, value] of Object.entries(values)) element.setAttribute(name, String(value))
  }
  if (shape.shape === 'ellipse') set({ cx: shape.x + shape.w / 2, cy: shape.y + shape.h / 2, rx: shape.w / 2, ry: shape.h / 2 })
  else set({ x: shape.x, y: shape.y, width: shape.w, height: shape.h })
  if (shape.shape === 'redact') {
    // 둥근 모서리도 두지 않는다(모서리로 글자가 새지 않게). CSS 배경은 인쇄에서 빠질 수 있어 SVG 칠을 쓴다
    set({ fill: '#000000', stroke: 'none' })
  } else {
    const dash = dashOf(shape)
    set({ stroke: shape.color, 'stroke-width': shape.width, fill: shape.fill === true ? shape.color : 'none' })
    if (shape.shape === 'rect') set({ rx: 1.5 })
    if (shape.fill === true) set({ 'fill-opacity': 0.14 })
    const pattern = dashArray(dash, shape.width)
    if (pattern !== undefined) set({ 'stroke-dasharray': pattern })
    if (dash === 'dot') set({ 'stroke-linecap': 'round' })
  }
  svg.appendChild(element)
}

function appendPrintedLine(svg: Element, ns: string, line: PdfLine) {
  const stroke = (element: Element) => {
    element.setAttribute('stroke', line.color)
    element.setAttribute('stroke-width', String(line.width))
    element.setAttribute('stroke-linecap', 'round')
    element.setAttribute('fill', 'none')
  }
  const body = document.createElementNS(ns, 'line')
  body.setAttribute('x1', String(line.x1))
  body.setAttribute('y1', String(line.y1))
  body.setAttribute('x2', String(line.x2))
  body.setAttribute('y2', String(line.y2))
  stroke(body)
  const pattern = dashArray(dashOf(line), line.width)
  if (pattern !== undefined) body.setAttribute('stroke-dasharray', pattern)
  svg.appendChild(body)
  // 화면(PdfOverlayLayer 의 arrowHead)과 같은 촉 모양
  const appendHead = (tipX: number, tipY: number, fromX: number, fromY: number) => {
    const angle = Math.atan2(tipY - fromY, tipX - fromX)
    const size = Math.max(6, line.width * 4)
    const spread = Math.PI / 7
    const head = document.createElementNS(ns, 'polyline')
    head.setAttribute('points', [
      `${tipX - Math.cos(angle - spread) * size},${tipY - Math.sin(angle - spread) * size}`,
      `${tipX},${tipY}`,
      `${tipX - Math.cos(angle + spread) * size},${tipY - Math.sin(angle + spread) * size}`,
    ].join(' '))
    stroke(head)
    head.setAttribute('stroke-linejoin', 'round')
    svg.appendChild(head)
  }
  if (line.arrow === true) appendHead(line.x2, line.y2, line.x1, line.y1)
  if (line.arrowStart === true) appendHead(line.x1, line.y1, line.x2, line.y2)
}

function printedImage(box: PdfImageBox, url: string, pageW: number, pageH: number): HTMLImageElement {
  const element = document.createElement('img')
  element.className = 'iwae-print-image'
  element.alt = box.alt ?? ''
  element.src = url
  element.style.left = `${(box.x / pageW) * 100}%`
  element.style.top = `${(box.y / pageH) * 100}%`
  element.style.width = `${(box.w / pageW) * 100}%`
  element.style.height = `${(box.h / pageH) * 100}%`
  return element
}

function printedText(box: PdfTextBox, pageW: number, pageH: number, mmPerPoint: number): HTMLElement {
  const element = document.createElement('div')
  element.className = `iwae-print-text${box.border === true ? ' iwae-print-text-border' : ''}`
  if (box.border === true && box.borderColor !== undefined) element.style.borderColor = box.borderColor
  element.textContent = box.text
  element.style.left = `${(box.x / pageW) * 100}%`
  element.style.top = `${(box.y / pageH) * 100}%`
  element.style.width = `${(box.w / pageW) * 100}%`
  element.style.fontSize = `${box.size * mmPerPoint}mm`
  element.style.color = box.color
  element.style.fontFamily = overlayFontCss(box.font, PRINT_DEFAULT_FONT_CSS)
  element.style.fontWeight = box.bold === true ? '700' : '400'
  if (box.fill !== undefined) element.style.background = textFillColor(box.fill)
  return element
}

/** Markdown 종이: 보이는 본문(형광펜 포함)을 그대로 종이에 흘려 찍는다 */
function markdownPaper(html: string): HTMLElement {
  const root = document.createElement('div')
  root.className = 'iwae-print-markdown'
  // 종이는 늘 희다: 앱·문서 테마가 어두워도 밝은 문서 색으로 찍는다
  root.setAttribute('data-markdown-theme', 'light')
  for (const [name, value] of Object.entries(markdownThemeVars('light', 100))) root.style.setProperty(name, String(value))
  const article = document.createElement('article')
  article.className = 'markdown-pane markdown-print-body'
  article.innerHTML = html
  restoreDocumentStyles(article)
  root.appendChild(article)
  return root
}

const MARKDOWN_CSS = '@media print { .iwae-print-markdown .markdown-print-body { display: block; height: auto; overflow: visible; padding: 0; color: #111; background: #fff; font-size: 10.5pt; } .iwae-print-markdown .markdown-print-body > * { max-width: none; zoom: 1; } .iwae-print-redacted { color: #000 !important; background: #000; } .iwae-print-redacted-box { display: inline-block; height: 0; max-width: 100%; border: 0 solid #000; } }'

/** 글에는 쪽 모양이 없어 「자동」은 세로다 */
const markdownSheet = (options: PrintOptions) => printSheet(options, undefined)

/** `pages` 는 찍을 장(0-기반). null 이면 전부 */
export async function printMarkdown(title: string, html: string, options: PrintOptions, target: PrintTarget, pages: readonly number[] | null = null): Promise<void> {
  const sheet = markdownSheet(options)
  await withPaper(markdownPaper(html), sheet, title, MARKDOWN_CSS, () => send(target, sheet, pages === null ? '' : rangeText(pages)))
}

/** 찍힐 모습 그대로의 PDF. 몇 장이고 어디서 끊기는지는 찍어 봐야 안다. 다 쓰면 closeMarkdownPreview 로 닫는다 */
export function openMarkdownPreview(title: string, html: string, options: PrintOptions): Promise<PdfDocMeta> {
  const sheet = markdownSheet(options)
  return withPaper(markdownPaper(html), sheet, title, MARKDOWN_CSS, () => openPrintPreview(sheet))
}

export function closeMarkdownPreview(docId: string): void {
  void clearPrintPreviews([docId]).catch(() => undefined)
}
