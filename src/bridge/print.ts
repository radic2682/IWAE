/**
 * 인쇄 이음매. 화면이 `@media print` 로 준비해 둔 종이를 Rust(printing.rs)가 프린터나 PDF 로 바로 보낸다.
 * `window.print()` 는 Edge 의 인쇄 창을 띄우고 종이에 앱의 내부 주소를 찍어서, 바로 보낼 수 없는 곳(macOS·브라우저)에서만 쓴다.
 */
import { isDesktop } from './window'
import type { PdfDocMeta } from './pdf'

export interface PrinterInfo {
  readonly name: string
  readonly isDefault: boolean
}

export interface PrinterList {
  /** false 면 운영체제 인쇄 창을 쓴다 */
  readonly supported: boolean
  readonly printers: readonly PrinterInfo[]
}

export interface PrinterAbility {
  readonly papers: readonly string[]
  readonly color: boolean
  readonly duplex: boolean
}

export type PrintDuplex = 'off' | 'longEdge' | 'shortEdge'

/** 돌린 뒤의 종이 한 장(mm) */
export interface PrintSheet {
  readonly widthMm: number
  readonly heightMm: number
  readonly marginMm: number
}

export interface PrintJob {
  readonly printer: string
  readonly sheet: PrintSheet
  readonly copies: number
  readonly color: boolean
  readonly duplex: PrintDuplex
  /** 찍을 장("1-3,5"). 비면 전부 */
  readonly ranges: string
}

export async function listPrinters(): Promise<PrinterList> {
  if (!isDesktop()) return { supported: false, printers: [] }
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<PrinterList>('print_printers')
}

export async function printerAbility(name: string): Promise<PrinterAbility> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<PrinterAbility>('print_printer_ability', { name })
}

export async function printWindow(job: PrintJob): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('print_window', { job })
}

/** 저장할 자리를 묻는다. 그만두면 null */
export async function pickPrintPdfPath(title: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  return save({ defaultPath: `${title.replace(/[\\/:*?"<>|]/gu, ' ').trim()}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
}

export async function printWindowToPdf(path: string, sheet: PrintSheet, ranges: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('print_window_to_pdf', { path, sheet, ranges })
}

/** 준비된 종이를 임시 PDF 로 만들어 연다(미리보기) */
export async function openPrintPreview(sheet: PrintSheet): Promise<PdfDocMeta> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<PdfDocMeta>('print_preview', { sheet })
}

export async function clearPrintPreviews(docIds: readonly string[]): Promise<void> {
  if (!isDesktop()) return
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('print_preview_clear', { docIds })
}
