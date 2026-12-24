import { describe, expect, it } from 'vitest'
import { buildIssueUrl, buildReport, ISSUE_URL_LIMIT, redactText } from './supportReport'
import { clearRecordedErrors, recordedErrors, recordError } from './errorBuffer'

describe('redactText', () => {
  it('Vault 경로와 파일 이름을 자리표시자로 바꾼다', () => {
    const out = redactText('open C:\\Users\\kim\\Documents\\내 Vault\\논문.pdf failed', { vaultRoot: 'C:\\Users\\kim\\Documents\\내 Vault' }) // release-scan-allow
    expect(out).not.toContain('kim')
    expect(out).not.toContain('논문')
    expect(out).toContain('<vault>')
  })
  it('남은 절대 경로와 파일 이름을 가린다', () => {
    expect(redactText('read /Users/kim/notes/secret plan.md')).not.toContain('kim')
    expect(redactText('error in thesis-final.pdf at line 3')).toBe('error in <file>.pdf at line 3')
  })
  it('키와 토큰을 가린다', () => {
    const text = 'Authorization: Bearer abcdefghijklmnop key sk-ant-abcdefghijklmnopqrst api_key=XYZ12345 deepl 12345678-1234-1234-1234-123456789abc:fx'
    const out = redactText(text)
    for (const secret of ['abcdefghijklmnop', 'sk-ant', 'XYZ12345', '12345678-1234']) expect(out).not.toContain(secret)
  })
  it('주소의 질의 문자열과 메일을 뗀다', () => {
    const out = redactText('GET https://example.com/a/b?token=abc123&x=1 by me@mail.com') // release-scan-allow
    expect(out).toBe('GET https://example.com/a/b by <email>')
  })
})

describe('buildReport', () => {
  const base = { description: '열면 멈춰요', appVersion: '0.1.10', os: 'Windows 10/11', includeLogs: true, logLines: ['INFO ok', 'ERROR C:\\Users\\a\\b.pdf'], errors: [], vaultRoot: null } // release-scan-allow
  it('기록을 끄면 본문에 기록이 없다', () => {
    const report = buildReport({ ...base, includeLogs: false })
    expect(report.body).not.toContain('app log')
    expect(report.body).toContain('0.1.10')
  })
  it('기록은 가려진 채 들어간다', () => {
    expect(buildReport(base).body).not.toContain('C:\\Users')
  })
  it('짧으면 한 주소에, 길면 줄이고 붙여넣기를 안내한다', () => {
    const short = buildReport(base)
    expect(buildIssueUrl(short, base).needsPaste).toBe(false)
    const big = buildReport({ ...base, logLines: Array.from({ length: 120 }, (_, i) => `INFO line ${i} ${'word '.repeat(20)}`) })
    const link = buildIssueUrl(big, base)
    expect(link.needsPaste).toBe(true)
    expect(link.url.length).toBeLessThanOrEqual(ISSUE_URL_LIMIT)
    expect(link.url.startsWith('https://github.com/radic2682/IWAE/issues/new?')).toBe(true)
  })
})

describe('error buffer', () => {
  it('최대 개수를 넘으면 오래된 것부터 버린다', () => {
    clearRecordedErrors()
    for (let i = 0; i < 60; i += 1) recordError('error', new Error(`e${i}`))
    const all = recordedErrors()
    expect(all).toHaveLength(50)
    expect(all[0]?.message).toContain('e10')
  })
})

describe('redactText file names with spaces', () => {
  it('hides the whole name of a file inside the vault even when it has spaces', () => {
    const out = redactText('open C:\\Users\\kim\\Docs\\My Vault\\비밀 폴더\\비밀 문서.PDF failed', { vaultRoot: 'C:\\Users\\kim\\Docs\\My Vault' }) // release-scan-allow
    expect(out).toBe('open <vault>/<file>.pdf failed')
  })
})

describe('공백이 든 경로', () => {
  it('Windows 경로: 공백이 든 폴더·사용자·파일 이름까지 통째로 가린다', () => {
    expect(redactText('path C:\\Users\\someone\\Secret Folder\\file.pdf')).toBe('path <path>') // release-scan-allow
    expect(redactText('open C:\\Users\\Gil Dong\\My Stuff')).toBe('open <path>') // release-scan-allow
    expect(redactText('saved C:/Users/Gil Dong/my secret notes.md ok')).toBe('saved <path> ok') // release-scan-allow
    expect(redactText('C:\\Users\\a b -> D:\\c d')).not.toMatch(/a b|c d/) // release-scan-allow
    expect(redactText('copy /Users/Gil Dong/a b.pdf done')).toBe('copy <path> done') // release-scan-allow
  })

  it('UNC 경로', () => {
    expect(redactText('read \\\\nas\\Team Share\\Kim Lab\\final draft.docx now')).toBe('read <path> now') // release-scan-allow
    expect(redactText('read \\\\nas\\Team Share\\Kim Lab')).toBe('read <path>') // release-scan-allow
  })

  it('가를 수 있는 뒤 문장은 남긴다', () => {
    expect(redactText('C:\\Users\\Gil Dong\\My Stuff: access denied')).toBe('<path>: access denied') // release-scan-allow
    expect(redactText('C:\\data\\x y failed to open')).toBe('<path> failed to open') // release-scan-allow
    expect(redactText('Folder C:\\data\\x y. Try again.')).toBe('Folder <path>. Try again.') // release-scan-allow
    expect(redactText('"C:\\data\\x y" was skipped')).toBe('"<path>" was skipped') // release-scan-allow
  })

  it('Vault 안의 폴더 이름도 가린다', () => {
    expect(redactText('list D:\\v\\Secret Folder: denied', { vaultRoot: 'D:\\v' })).toBe('list <vault>/<path>: denied') // release-scan-allow
  })
})

describe('띄어쓰기가 있는 파일 이름', () => {
  it('기록에서는 이름인지 문장인지 모르면 함께 가린다', () => {
    const log = (text: string) => redactText(text, { log: true })
    expect(log('Could not open my secret plan.pdf')).toBe('Could not open <file>.pdf')
    expect(log('[2026-12-25][INFO][app] failed to read my secret plan.pdf at line 3')).toBe('[2026-12-25][INFO][app] failed to read <file>.pdf at line 3')
    expect(log('failed to open My index of secrets.pdf')).toBe('failed to open <file>.pdf')
    expect(log('비밀 계약 초안.md 을 저장하지 못했습니다')).toBe('<file>.md 을 저장하지 못했습니다')
    expect(log('파일을 찾지 못했습니다: 비밀 계약 (최종).PDF')).toBe('파일을 찾지 못했습니다: <file>.pdf')
    expect(log('Papers/비밀 폴더/비밀 계약.pdf not found')).toBe('<file>.pdf not found')
    expect(log('error in thesis-final.pdf at line 3')).toBe('error in <file>.pdf at line 3')
    expect(log('GET http://iwae.localhost/page/ab/0 200')).toBe('GET http://iwae.localhost/page/ab/0 200')
  })

  it('따옴표로 싼 이름은 어디서나 통째로 가린다', () => {
    expect(redactText('「비밀 계약 초안.md」을 열지 못했습니다')).toBe('「<file>.md」을 열지 못했습니다')
    expect(redactText('read "my secret plan.pdf"')).toBe('read "<file>.pdf"')
  })

  it('설명에서는 Vault 가 아는 이름을 통째로 가리고 문장은 남긴다', () => {
    const names = ['Papers', '비밀 폴더', '비밀 계약 초안.pdf', '계약 초안.pdf']
    expect(redactText('어제부터 비밀 계약 초안.pdf 가 안 열려요', { names })).toBe('어제부터 <file>.pdf 가 안 열려요')
    expect(redactText('비밀 폴더 안의 Papers 를 보면', { names })).toBe('<name> 안의 Papers 를 보면')
  })

  it('이슈 제목에도 이름과 경로가 남지 않는다', () => {
    const input = { description: '비밀 계약.pdf 가 안 열려요 C:\\Users\\kim\\a.pdf\n둘째 줄', appVersion: '1', os: 'w', includeLogs: true, logLines: ['open 비밀 계약.pdf'], errors: [], names: ['비밀 계약.pdf'] } // release-scan-allow
    const report = buildReport(input)
    expect(report.title).toBe('<file>.pdf 가 안 열려요 <path>')
    const url = decodeURIComponent(buildIssueUrl(report, input).url)
    expect(url).not.toContain('비밀')
    expect(url).not.toContain('kim')
  })
})
