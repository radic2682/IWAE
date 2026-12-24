// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PdfPrintDialog, type PrintSource } from './PdfPrintDialog'

const bridge = vi.hoisted(() => ({
  listPrinters: vi.fn(), printerAbility: vi.fn(), printWindow: vi.fn(), printWindowToPdf: vi.fn(), pickPrintPdfPath: vi.fn(), openPrintPreview: vi.fn(), clearPrintPreviews: vi.fn(),
}))
vi.mock('../../bridge/print', () => bridge)

const LASER = { name: 'Laser', isDefault: true }
const INK = { name: 'Ink', isDefault: false }
const pdf = (extra: Partial<Extract<PrintSource, { kind: 'pdf' }>> = {}): PrintSource => ({
  kind: 'pdf', docId: 'd1', pageCount: 12, page: 3, extras: { pageSizes: Array.from({ length: 12 }, () => [595, 842] as const), overlays: [] }, ...extra,
})

beforeEach(() => {
  window.localStorage.clear()
  for (const mock of Object.values(bridge)) mock.mockReset()
  bridge.listPrinters.mockResolvedValue({ supported: true, printers: [LASER, INK] })
  bridge.printerAbility.mockResolvedValue({ papers: ['A4', 'Letter'], color: true, duplex: true })
  bridge.printWindow.mockResolvedValue(undefined)
  bridge.printWindowToPdf.mockResolvedValue(undefined)
  bridge.clearPrintPreviews.mockResolvedValue(undefined)
})
afterEach(cleanup)

async function open(source: PrintSource = pdf()) {
  const onClose = vi.fn()
  const view = render(<PdfPrintDialog source={source} title="보고서" onClose={onClose} />)
  await waitFor(() => expect(bridge.listPrinters).toHaveBeenCalled())
  await act(async () => { await Promise.resolve() })
  return { onClose, ...view }
}
const radio = (group: string, name: string) => screen.getByRole('radiogroup', { name: group }).querySelectorAll('button')[
  [...screen.getByRole('radiogroup', { name: group }).querySelectorAll('button')].findIndex((item) => item.textContent === name)]!
const go = (name = '인쇄') => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })

describe('인쇄 창', () => {
  it('고른 설정 그대로 기본 프린터로 바로 보내고 닫는다', async () => {
    const { onClose } = await open()
    fireEvent.click(radio('쪽', '직접 입력'))
    fireEvent.change(screen.getByLabelText('인쇄할 쪽'), { target: { value: '2-4, 7' } })
    fireEvent.change(screen.getByLabelText('매수'), { target: { value: '2' } })
    fireEvent.click(radio('양면', '긴 변 넘김'))
    fireEvent.click(radio('색', '흑백'))
    expect(screen.getByText('종이 4장')).toBeTruthy()
    await go()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bridge.printWindow).toHaveBeenCalledWith({
      printer: 'Laser', copies: 2, color: false, duplex: 'longEdge', ranges: '', sheet: { widthMm: 210, heightMm: 297, marginMm: 10 },
    })
    // 종이는 다 보낸 뒤 걷힌다
    expect(document.querySelector('.iwae-print-root')).toBeNull()
    expect(document.body.classList.contains('iwae-printing')).toBe(false)
  })

  it('보내는 동안 고른 쪽만 종이로 붙어 있고 작업 이름은 문서 제목이다', async () => {
    let sheets = 0
    let title = ''
    bridge.printWindow.mockImplementation(async () => { sheets = document.querySelectorAll('.iwae-print-root > .iwae-print-sheet').length; title = document.title })
    await open()
    fireEvent.click(radio('쪽', '지금 쪽'))
    await go()
    await waitFor(() => expect(sheets).toBe(1))
    expect(title).toBe('보고서')
  })

  it('실패하면 창에 까닭을 보이고 다시 누를 수 있다', async () => {
    bridge.printWindow.mockRejectedValueOnce(new Error('프린터를 쓸 수 없습니다'))
    const { onClose } = await open()
    await go()
    expect((await screen.findByRole('alert')).textContent).toBe('인쇄하지 못했습니다: 프린터를 쓸 수 없습니다')
    expect(onClose).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: '인쇄' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('쪽이나 매수를 잘못 쓰면 인쇄하지 않는다', async () => {
    await open()
    fireEvent.click(radio('쪽', '직접 입력'))
    fireEvent.change(screen.getByLabelText('인쇄할 쪽'), { target: { value: 'abc' } })
    expect(screen.getByRole('alert').textContent).toContain('1-5, 8')
    fireEvent.keyDown(window, { key: 'Enter' })
    fireEvent.change(screen.getByLabelText('인쇄할 쪽'), { target: { value: '40' } })
    expect(screen.getByRole('alert').textContent).toBe('이 문서는 12쪽까지 있습니다')
    fireEvent.change(screen.getByLabelText('인쇄할 쪽'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('매수'), { target: { value: '0' } })
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(bridge.printWindow).not.toHaveBeenCalled()
  })

  it('프린터가 못 하는 용지·색·양면은 고를 수 없다', async () => {
    window.localStorage.setItem('iwae:print-options:v1', JSON.stringify({ marginMm: 10, orientation: 'auto', paper: 'A3' }))
    window.localStorage.setItem('iwae:print-device:v1', JSON.stringify({ name: 'Ink', color: true, duplex: 'longEdge' }))
    bridge.printerAbility.mockResolvedValue({ papers: ['A4'], color: false, duplex: false })
    await open()
    await waitFor(() => expect(radio('용지', 'A3').disabled).toBe(true))
    expect(screen.queryByRole('radiogroup', { name: '색' })).toBeNull()
    expect(screen.queryByRole('radiogroup', { name: '양면' })).toBeNull()
    await go()
    await waitFor(() => expect(bridge.printWindow).toHaveBeenCalled())
    expect(bridge.printWindow.mock.calls[0]![0]).toMatchObject({ printer: 'Ink', color: false, duplex: 'off', sheet: { widthMm: 210 } })
    // 다른 프린터에서는 다시 A3 로 찍게 고른 값은 남긴다
    expect(JSON.parse(window.localStorage.getItem('iwae:print-options:v1')!).paper).toBe('A3')
  })

  it('「PDF로 저장」은 자리를 묻고, 그만두면 창에 머문다', async () => {
    window.localStorage.setItem('iwae:print-device:v1', JSON.stringify({ name: '\n' }))
    const { onClose } = await open()
    bridge.pickPrintPdfPath.mockResolvedValueOnce(null)
    await go('저장')
    expect(onClose).not.toHaveBeenCalled()
    bridge.pickPrintPdfPath.mockResolvedValueOnce('C:/x/a.pdf')
    await go('저장')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bridge.printWindowToPdf).toHaveBeenCalledWith('C:/x/a.pdf', { widthMm: 210, heightMm: 297, marginMm: 10 }, '')
    expect(bridge.printWindow).not.toHaveBeenCalled()
  })

  it('바로 보낼 수 없는 운영체제에서는 프린터 칸 없이 시스템 인쇄 창을 띄운다', async () => {
    bridge.listPrinters.mockResolvedValue({ supported: false, printers: [] })
    const print = vi.spyOn(window, 'print').mockImplementation(() => { window.dispatchEvent(new Event('afterprint')) })
    const { onClose } = await open()
    await screen.findByText('프린터는 다음 창에서 고릅니다')
    expect(screen.queryByRole('combobox', { name: '프린터' })).toBeNull()
    await go()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(print).toHaveBeenCalledTimes(1)
    print.mockRestore()
  })

  it('Markdown 은 미리 찍어 본 장수로 고르고, 다 쓴 미리보기는 닫는다', async () => {
    bridge.openPrintPreview.mockResolvedValue({ docId: 'p1', pageCount: 4, pageSizes: Array.from({ length: 4 }, () => [595, 842]) })
    const { unmount } = await open({ kind: 'markdown', html: '<p>글</p>' })
    expect(await screen.findByText('1 / 4')).toBeTruthy()
    fireEvent.click(radio('쪽', '직접 입력'))
    fireEvent.change(screen.getByLabelText('인쇄할 쪽'), { target: { value: '1-2, 4' } })
    await go()
    await waitFor(() => expect(bridge.printWindow).toHaveBeenCalled())
    expect(bridge.printWindow.mock.calls[0]![0].ranges).toBe('1-2,4')
    unmount()
    expect(bridge.clearPrintPreviews).toHaveBeenCalledWith(['p1'])
  })
})
