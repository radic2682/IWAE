import { useEffect, useRef, useState } from 'react'
import { LockKey, X } from '@phosphor-icons/react'
import '../../ui/bibliography-dialog.css'
import { t } from '../../i18n'
import { isMacPlatform } from '../../core/platform'

/** 암호 PDF 를 열 때 암호를 묻는다. 「이 PC에 암호 저장」을 고르면 맞은 암호를 OS 자격 증명 저장소에 둔다 */
export function PdfPasswordDialog({ path, wrong, onSubmit, onCancel }: {
  readonly path: string
  readonly wrong: boolean
  readonly onSubmit: (answer: { password: string; remember: boolean }) => void
  readonly onCancel: () => void
}) {
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => { inputRef.current?.focus() }, [])
  const name = path.split(/[\\/]/u).at(-1) ?? path
  return (
    <div className="bib-dialog-backdrop" onClick={onCancel}>
      <form
        className="bib-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('PDF 암호')}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }}
        onSubmit={(event) => {
          event.preventDefault()
          if (password !== '') onSubmit({ password, remember })
        }}
      >
        <header className="bib-dialog-head">
          <LockKey size={16} aria-hidden="true" />
          <h2 className="bib-dialog-title">{t('암호로 보호된 PDF')} <small>{name}</small></h2>
          <button type="button" className="bib-dialog-close" aria-label={t('닫기')} onClick={onCancel}><X size={14} aria-hidden="true" /></button>
        </header>
        <label>
          <span>{wrong ? t('암호가 맞지 않습니다. 다시 입력하세요') : t('이 PDF를 열 암호')}</span>
          <input ref={inputRef} type="password" autoComplete="off" aria-label={t('암호')} value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label className="pdf-password-remember">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.currentTarget.checked)} />
          <span>{t('이 PC에 암호 저장')}</span>
        </label>
        <p className="bib-dialog-note">
          {remember ? null : <>{t('저장하지 않으면 앱을 닫을 때까지만 기억합니다.')} </>}
          {isMacPlatform()
            ? t('저장하면 macOS 키체인에 암호화해 둡니다. 이 macOS 계정으로 로그인한 사람과 이 계정에서 실행되는 프로그램은 이 PDF를 암호 없이 열 수 있습니다. 여러 사람이 쓰는 PC에서는 저장하지 마세요.')
            : t('저장하면 Windows 자격 증명 관리자에 암호화해 둡니다. 이 Windows 계정으로 로그인한 사람과 이 계정에서 실행되는 프로그램은 이 PDF를 암호 없이 열 수 있습니다. 여러 사람이 쓰는 PC에서는 저장하지 마세요.')}
        </p>
        <div className="bib-dialog-actions">
          <span className="bib-dialog-spacer" />
          <button type="button" onClick={onCancel}>{t('취소')}</button>
          <button type="submit" className="bib-dialog-primary" disabled={password === ''}>{t('열기')}</button>
        </div>
      </form>
    </div>
  )
}
