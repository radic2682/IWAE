// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { setPdfPasswordPrompt } from '../bridge/pdf'
import { App } from './App'

vi.mock('../bridge/pdf', async (importOriginal) => ({
  ...await importOriginal<typeof import('../bridge/pdf')>(),
  setPdfPasswordPrompt: vi.fn(),
}))
// 「여는 중」에 머물게 한다
vi.mock('../bridge/vault', async (importOriginal) => ({
  ...await importOriginal<typeof import('../bridge/vault')>(),
  recentVaults: () => new Promise<never>(() => undefined),
}))

describe('App — 암호 PDF 되살리기', () => {
  it('「Vault를 여는 중…」 화면에서도 암호 창을 띄운다', async () => {
    render(<App developmentPreview={false} />)
    const ask = vi.mocked(setPdfPasswordPrompt).mock.calls.map((call) => call[0]).filter((prompt) => prompt !== null).at(-1)!
    act(() => { void ask({ path: 'C:/Vault/잠긴.pdf', wrong: false }) })
    expect(screen.getByText('Vault를 여는 중…')).toBeTruthy()
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Vault를 여는 중…')).toBeTruthy()
  })
})
