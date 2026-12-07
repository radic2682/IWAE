import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { FileText, X } from '@phosphor-icons/react'
import { t } from '../../i18n'
import { errorText } from '../../core/errorText'
import { cleanEntryName } from '../../bridge/vaultFiles'
import { markdownNameTaken, stripMarkdownExtension, suggestedMarkdownName } from '../../core/newMarkdown'
import { useFocusTrap } from '../../ui/useFocusTrap'
import '../../ui/bibliography-dialog.css'

export interface NewMarkdownDialogProps {
  /** 만들 폴더('' = Vault 맨 위). 화면에 위치로 보인다 */
  readonly folderPath: string
  /** 그 폴더에 이미 있는 .md 파일 이름들 */
  readonly existingNames: readonly string[]
  /** 이름(확장자 없이)으로 문서를 만들고 연다 */
  readonly onCreate: (folderPath: string, name: string) => Promise<void>
  readonly onClose: () => void
}

/** 새 Markdown 만들기: 이름만 묻는다. 같은 이름이 있으면 번호를 붙여 피한다(파일 쓰기에서 다시 본다) */
export function NewMarkdownDialog({ folderPath, existingNames, onCreate, onClose }: NewMarkdownDialogProps) {
  const [name, setName] = useState(() => suggestedMarkdownName(existingNames, t('제목 없는 Markdown')))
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
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    let clean: string
    try {
      clean = cleanEntryName(stripMarkdownExtension(name))
    } catch (cause) {
      setError(errorText(cause))
      nameRef.current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onCreate(folderPath, clean)
      onClose()
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }
  const taken = markdownNameTaken(existingNames, stripMarkdownExtension(name))
  return createPortal(
    <div className="bib-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <form
        ref={dialogRef}
        className="bib-dialog new-markdown-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('새 Markdown 만들기')}
        onSubmit={(event) => void submit(event)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          if (!busy) onClose()
        }}
      >
        <header className="bib-dialog-head">
          <FileText size={16} aria-hidden="true" />
          <h2 className="bib-dialog-title">{t('새 Markdown 만들기')} <small>{folderPath === '' ? t('Vault 맨 위') : folderPath.split('/').join(' / ')}</small></h2>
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
        {taken && error === null ? <p className="bib-dialog-note">{t('같은 이름이 있어 번호를 붙여 만듭니다.')}</p> : null}
        {error !== null ? <p className="bib-dialog-error" role="alert">{error}</p> : null}
        <div className="bib-dialog-actions">
          <span className="bib-dialog-spacer" />
          <button type="button" onClick={onClose} disabled={busy}>{t('취소')}</button>
          <button type="submit" className="bib-dialog-primary" disabled={busy || name.trim() === ''}>{busy ? t('만드는 중…') : t('만들기')}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
