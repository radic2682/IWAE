import { beforeEach, describe, expect, it, vi } from 'vitest'

const fs = vi.hoisted(() => ({
  exists: vi.fn(),
  mkdir: vi.fn(),
  rename: vi.fn(),
  writeFile: vi.fn(),
  readFile: vi.fn(),
  stat: vi.fn(),
}))
vi.mock('@tauri-apps/plugin-fs', () => fs)
vi.mock('@tauri-apps/api/path', () => ({ join: vi.fn(async (...parts: string[]) => parts.join('/')) }))

import { loadPdfImageUrl, PdfImageError, storePdfImage } from './pdfImages'

const vault = { root: 'C:/Vault' }
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7])

beforeEach(() => {
  for (const fn of Object.values(fs)) fn.mockReset()
  fs.exists.mockResolvedValue(false)
})

describe('storePdfImage', () => {
  it('내용의 sha256 이름으로 .iwae/pdf-images 에 쓴다', async () => {
    const stored = await storePdfImage(vault, PNG)
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', PNG)), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(stored).toEqual({ src: `.iwae/pdf-images/${digest}.png`, type: 'png' })
    expect(fs.mkdir).toHaveBeenCalledWith('C:/Vault/.iwae/pdf-images', { recursive: true })
    // 임시 이름으로 쓰고 옮긴다(쓰다 끊겨도 이름이 맞는 깨진 파일이 남지 않게)
    const [temporary] = fs.writeFile.mock.calls[0]!
    expect(String(temporary)).toMatch(new RegExp(`^C:/Vault/\\.iwae/pdf-images/${digest}\\.png\\.[a-z0-9]+\\.tmp$`))
    expect(fs.rename).toHaveBeenCalledWith(temporary, `C:/Vault/.iwae/pdf-images/${digest}.png`)
  })

  it('같은 그림을 또 넣으면 다시 쓰지 않는다', async () => {
    fs.exists.mockResolvedValue(true)
    const stored = await storePdfImage(vault, PNG)
    expect(stored.src).toMatch(/^\.iwae\/pdf-images\/[0-9a-f]{64}\.png$/u)
    expect(fs.writeFile).not.toHaveBeenCalled()
  })

  it('25MB 를 넘으면 너무 크다고 거절한다', async () => {
    const big = new Uint8Array(25 * 1024 * 1024 + 1)
    big.set(PNG)
    await expect(storePdfImage(vault, big)).rejects.toMatchObject({ problem: 'too-large' })
    expect(fs.writeFile).not.toHaveBeenCalled()
  })

  it('그림이 아니거나 SVG·BMP 같은 형식이면 거절한다', async () => {
    await expect(storePdfImage(vault, new TextEncoder().encode('<svg/>'))).rejects.toBeInstanceOf(PdfImageError)
    await expect(storePdfImage(vault, Uint8Array.from([0x42, 0x4d, 0, 0, 0, 0]))).rejects.toMatchObject({ problem: 'unsupported' })
    expect(fs.writeFile).not.toHaveBeenCalled()
  })
})

describe('loadPdfImageUrl', () => {
  it('파일을 읽어 blob 주소로 돌려주고, 같은 경로는 한 번만 읽는다', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:one') as typeof URL.createObjectURL
    fs.stat.mockResolvedValue({ size: PNG.length })
    fs.readFile.mockResolvedValue(PNG)
    const src = `.iwae/pdf-images/${'e'.repeat(64)}.png`
    expect(await loadPdfImageUrl(vault, src)).toBe('blob:one')
    expect(await loadPdfImageUrl(vault, src)).toBe('blob:one')
    expect(fs.readFile).toHaveBeenCalledTimes(1)
    expect(fs.readFile).toHaveBeenCalledWith(`C:/Vault/${src}`)
  })

  it('안전하지 않은 경로나 못 읽는 파일은 null(읽지도 않는다)', async () => {
    expect(await loadPdfImageUrl(vault, '.iwae/pdf-images/../../x.png')).toBeNull()
    expect(fs.readFile).not.toHaveBeenCalled()
    fs.stat.mockRejectedValue(new Error('없음'))
    const missing = `.iwae/pdf-images/${'f'.repeat(64)}.png`
    expect(await loadPdfImageUrl(vault, missing)).toBeNull()
    // 실패는 기억하지 않는다(나중에 파일이 생기면 다시 읽는다)
    fs.stat.mockResolvedValue({ size: PNG.length })
    fs.readFile.mockResolvedValue(PNG)
    URL.createObjectURL = vi.fn(() => 'blob:two') as typeof URL.createObjectURL
    expect(await loadPdfImageUrl(vault, missing)).toBe('blob:two')
  })
})
