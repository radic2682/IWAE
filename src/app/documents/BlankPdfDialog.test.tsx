// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BlankPdfDialog, mmToPoints, nextBlankPdfName } from './BlankPdfDialog'

afterEach(cleanup)

function open(existingNames: readonly string[] = [], onCreate = vi.fn().mockResolvedValue(undefined), onClose = vi.fn()) {
  render(<BlankPdfDialog folderPath="" existingNames={existingNames} onCreate={onCreate} onClose={onClose} />)
  return { onCreate, onClose }
}

describe('nextBlankPdfName', () => {
  it('비어 있으면 기본 이름, 있으면 2, 3 … 으로 올린다', () => {
    expect(nextBlankPdfName([])).toBe('제목 없는 PDF')
    expect(nextBlankPdfName(['제목 없는 PDF.pdf'])).toBe('제목 없는 PDF 2')
    expect(nextBlankPdfName(['제목 없는 PDF.pdf', '제목 없는 PDF 2.pdf'])).toBe('제목 없는 PDF 3')
    // 대소문자와 확장자 유무는 가리지 않는다
    expect(nextBlankPdfName(['제목 없는 pdf.PDF', '제목 없는 PDF'])).toBe('제목 없는 PDF 2')
  })
})

describe('BlankPdfDialog', () => {
  it('같은 이름이 있으면 번호를 붙여 채우고, 만들면 A4 크기를 포인트로 보낸다', async () => {
    const { onCreate, onClose } = open(['제목 없는 PDF.pdf'])
    expect((screen.getByLabelText('이름') as HTMLInputElement).value).toBe('제목 없는 PDF 2')
    expect(screen.getByText('210 × 297 mm')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    const spec = onCreate.mock.calls[0]![0] as { folderPath: string; name: string; widthPt: number; heightPt: number; pages: number }
    expect(spec.name).toBe('제목 없는 PDF 2')
    expect(spec.folderPath).toBe('')
    expect(spec.pages).toBe(1)
    expect(spec.widthPt).toBeCloseTo(mmToPoints(210), 5)
    expect(spec.heightPt).toBeCloseTo(mmToPoints(297), 5)
    expect(spec.widthPt).toBeCloseTo(595.28, 1)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('제출할 때 이름이 이미 있으면 인라인 오류를 보이고 만들지 않는다', async () => {
    const { onCreate } = open(['보고서.pdf'])
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '보고서' } })
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    expect((await screen.findByRole('alert')).textContent).toContain('같은 이름의 PDF가 이미 있습니다')
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('이름 끝의 .pdf 는 떼고 보낸다', async () => {
    const { onCreate } = open()
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '메모.pdf' } })
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalled())
    expect((onCreate.mock.calls[0]![0] as { name: string }).name).toBe('메모')
  })

  it('방향을 가로로 바꾸면 폭과 높이가 바뀌고 미리보기도 가로로 눕는다', () => {
    open()
    const preview = screen.getByTestId('blank-pdf-preview')
    expect(parseInt(preview.style.width)).toBeLessThan(parseInt(preview.style.height))
    fireEvent.click(screen.getByRole('radio', { name: '가로' }))
    expect(screen.getByText('297 × 210 mm')).toBeTruthy()
    expect(parseInt(preview.style.width)).toBeGreaterThan(parseInt(preview.style.height))
    fireEvent.click(screen.getByRole('radio', { name: '세로' }))
    expect(screen.getByText('210 × 297 mm')).toBeTruthy()
  })

  it('화면 16:9 는 가로로 시작하고, 정사각은 방향을 못 바꾼다', () => {
    open()
    fireEvent.click(screen.getByRole('radio', { name: '화면 16:9' }))
    expect(screen.getByText('338.7 × 190.5 mm')).toBeTruthy()
    expect(screen.getByRole('radio', { name: '가로' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: '정사각' }))
    expect(screen.getByText('210 × 210 mm')).toBeTruthy()
    expect((screen.getByRole('radio', { name: '가로' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('radio', { name: '세로' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('직접 입력은 50~1000 mm 만 받고, 범위 밖이면 만들 수 없다', async () => {
    const { onCreate } = open()
    fireEvent.click(screen.getByRole('radio', { name: '직접 입력' }))
    const width = screen.getByLabelText('폭 (mm)')
    const height = screen.getByLabelText('높이 (mm)')
    const create = screen.getByRole('button', { name: '만들기' }) as HTMLButtonElement
    fireEvent.change(width, { target: { value: '49' } })
    expect(create.disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('50에서 1000')
    fireEvent.change(width, { target: { value: '1001' } })
    expect(create.disabled).toBe(true)
    fireEvent.change(width, { target: { value: '' } })
    expect(create.disabled).toBe(true)
    fireEvent.change(width, { target: { value: '50' } })
    fireEvent.change(height, { target: { value: '1000' } })
    expect(create.disabled).toBe(false)
    expect(screen.getByText('50 × 1000 mm')).toBeTruthy()
    // 직접 입력의 방향 단추는 폭과 높이를 맞바꾼다
    fireEvent.click(screen.getByRole('radio', { name: '가로' }))
    expect((width as HTMLInputElement).value).toBe('1000')
    expect((height as HTMLInputElement).value).toBe('50')
    fireEvent.click(create)
    await waitFor(() => expect(onCreate).toHaveBeenCalled())
    const spec = onCreate.mock.calls[0]![0] as { widthPt: number; heightPt: number }
    expect(spec.widthPt).toBeCloseTo(mmToPoints(1000), 5)
    expect(spec.heightPt).toBeCloseTo(mmToPoints(50), 5)
  })

  it('쪽 수는 1~200 의 정수만 받는다', () => {
    open()
    const pages = screen.getByLabelText('쪽 수')
    const create = screen.getByRole('button', { name: '만들기' }) as HTMLButtonElement
    for (const bad of ['0', '201', '1.5', '']) {
      fireEvent.change(pages, { target: { value: bad } })
      expect(create.disabled, bad).toBe(true)
    }
    for (const good of ['1', '200', '12']) {
      fireEvent.change(pages, { target: { value: good } })
      expect(create.disabled, good).toBe(false)
    }
  })

  it('만들기가 실패하면 이유를 인라인으로 보이고 창을 닫지 않는다', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('디스크가 가득 찼습니다'))
    const { onClose } = open([], onCreate)
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    expect((await screen.findByRole('alert')).textContent).toContain('디스크가 가득 찼습니다')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Enter 로 만들고 Esc 로 취소한다', async () => {
    const { onCreate, onClose } = open()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.submit(screen.getByRole('dialog'))
    await waitFor(() => expect(onCreate).toHaveBeenCalled())
  })

  it('Tab 이 창 밖으로 나가지 않는다', () => {
    open()
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
    const create = screen.getByRole('button', { name: '만들기' })
    create.focus()
    expect(fireEvent.keyDown(create, { key: 'Tab' })).toBe(false)
    expect(dialog.contains(document.activeElement)).toBe(true)
  })
})
