import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowClockwise, Copy, Lightning, TextAa, Translate, X } from '@phosphor-icons/react'
import { announceAction } from '../actionFeedback'
import { t } from '../../i18n'
import { imeKey } from '../../ui/ime'
import { explainTranslationError, isTranslationNotConfigured } from '../../core/translationErrors'
import { guessLanguage, normalizeSelectionText, normalizeTypedText, sameLanguageFallback } from '../../core/translationText'
import { OPEN_TRANSLATION_SETTINGS_EVENT, TranslationCardSettingsContext, useEffectiveTargetLanguage } from '../../ui/TranslationCard'
import { TranslationLanguageBar } from '../../ui/TranslationLanguageBar'
import { pickSource, pickTarget, setTranslationSource, sourceForNewText, swapPair, type LanguagePair } from '../../ui/translationPair'
import { isDragExempt } from '../../ui/dragExempt'
import { TranslatorContext } from './translatorContext'
import { useReaderSelection } from '../documents/readerSelectionStore'
import { PANEL_MIN_HEIGHT, PANEL_MIN_WIDTH, TOPBAR_HEIGHT_PX, consumeTranslatorFocus, placePanel, subscribeTranslatorFocus, updateTranslatorWindow, useTranslatorWindow, type PanelBox } from './translatorPanelState'
import '../../ui/translator-panel.css'

type ResultState =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'result'; readonly text: string; readonly model: string }
  | { readonly status: 'error'; readonly message: string }

/** 자동 번역이 한 번에 보내는 글자 수의 한계: 긴 글은 서비스(와 요금)를 아끼려고 사람이 번역을 눌러야 한다 */
export const AUTO_TRANSLATE_MAX_CHARS = 2000
/** 고른 글: 고르는 손이 멈추고 이만큼(ms) 지나야 번역한다 */
const AUTO_SELECTION_DELAY_MS = 300
/** 쓰거나 붙여 넣은 글: 입력이 멈추고 이만큼(ms) 지나야 번역한다 */
const AUTO_TYPING_DELAY_MS = 700
/** 마우스 단추가 눌려 있는 동안 고른 글을 번역하지 않고 기다리는 점검 간격(ms) */
const POINTER_POLL_MS = 100

/** 단추를 눌러도 문서에서 고른 글이 풀리지 않게 한다 */
const keepSelection = (event: SyntheticEvent) => event.preventDefault()

function friendlyError(message: string): string {
  const explained = explainTranslationError(message, /ollama/iu.test(message))
  return explained.kind === 'key' || explained.kind === 'quota' || explained.kind === 'region' ? explained.text : message
}

interface Gesture {
  readonly mode: 'move' | 'resize'
  readonly startX: number
  readonly startY: number
  readonly box: PanelBox
}

/**
 * 번역기: 앱 창 전체에 떠 있는 창이다. 칸이나 탭에 붙지 않아서 창 안 어디로든 옮길 수 있고(상단바 아래 · 창 가장자리 안쪽),
 * 머리 줄을 잡고 끌어 옮기고 오른쪽 아래 모서리로 크기를 바꾼다. 열림 · 자리 · 크기는 창 하나에 하나만 기억한다.
 * 도구줄의 번역기 단추(와 접두키 w · display-popup)가 열고 닫는다. 닫혀 있으면 아무것도 그리지 않는다.
 */
export function TranslatorPanel() {
  const stored = useTranslatorWindow()
  if (!stored.open) return null
  return createPortal(<TranslatorWindow stored={stored} />, document.body)
}

function TranslatorWindow({ stored }: { readonly stored: ReturnType<typeof useTranslatorWindow> }) {
  const service = useContext(TranslatorContext)
  const settings = useContext(TranslationCardSettingsContext)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const windowRef = useRef<HTMLDivElement | null>(null)
  // 열릴 때 포커스가 있던 곳: 닫거나 Esc 를 누르면 그 자리로 돌려준다(키 · 명령으로 열면 입력칸이 포커스를 가져가므로)
  const [opener] = useState<Element | null>(() => document.activeElement)
  const restoreFocus = (): boolean => {
    if (!(opener instanceof HTMLElement) || !opener.isConnected || opener === document.body || windowRef.current?.contains(opener) === true) return false
    opener.focus({ preventScroll: true })
    return true
  }
  const restoreRef = useRef(restoreFocus)
  restoreRef.current = restoreFocus
  // 앱 창 크기(창을 줄여도 번역기는 창 안에 머문다)
  const [bounds, setBounds] = useState<{ readonly width: number; readonly height: number }>(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useLayoutEffect(() => {
    const measure = () => setBounds((current) => (current.width === window.innerWidth && current.height === window.innerHeight ? current : { width: window.innerWidth, height: window.innerHeight }))
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const [draft, setDraft] = useState<PanelBox | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const placed = placePanel(draft ?? stored, { ...bounds, top: TOPBAR_HEIGHT_PX })
  const [input, setInput] = useState('')
  const [result, setResult] = useState<ResultState>({ status: 'idle' })
  const requestId = useRef(0)
  // 번역기에는 한 번에 하나만 보낼 수 있다(둘째는 "이미 진행 중" 오류): 앞 요청이 끝난 뒤에 다음 요청을 보낸다
  const inflight = useRef<Promise<unknown>>(Promise.resolve())
  // 가장 최근에 번역을 시작한 글: 같은 글을 자동 번역이 또 보내지 않게 한다
  const lastBody = useRef('')
  // 이미 다룬 문서 선택(같은 글을 다시 골라도 또 번역하지 않는다). 글을 직접 고치면 비운다(쓴 글이 다음 선택까지 이긴다)
  const seenSelection = useRef('')
  const [notice, setNotice] = useState<string | null>(null)
  const pendingLanguageChange = useRef(false)
  const selection = useReaderSelection()
  const effective = useEffectiveTargetLanguage(input)
  const sourceChoice = effective.source
  const target = effective.target ?? ''
  const detected = guessLanguage(normalizeSelectionText(input))
  const pending = result.status === 'pending'

  // fresh: 사람이 번역을 눌렀다(언어를 바꿔 다시 번역하는 것이 아님). 기억한 원문 언어가 글과 다르면 자동 감지로 돌린다
  // 직접 친 글은 사람이 나눈 줄바꿈을 지킨다(넣거나 붙여 넣는 글은 입력칸에 들어갈 때 이미 이어 둔다)
  const translateNow = useCallback(async (text: string, fresh = false, force = false) => {
    const body = normalizeTypedText(text)
    if (service === null || body === '' || effective.target === null) return
    const current = requestId.current + 1
    requestId.current = current
    lastBody.current = body
    setNotice(null)
    setResult({ status: 'pending' })
    const source = fresh ? sourceForNewText(body, effective.sourceOverride) : effective.sourceOverride
    // 대상 언어는 지금 보내는 글로 정한다(자동 번역은 입력칸이 다시 그려지기 전에 보낸다 — 앞 글의 언어로 정하면 한국어를 한국어로 보낸다)
    const target = source === undefined && settings !== null
      ? sameLanguageFallback(normalizeSelectionText(body), settings.targetLanguage) ?? settings.targetLanguage
      : effective.target
    // 앞 요청이 끝나기를 기다리는 사이 더 새 요청이 생겼으면 이 요청은 보내지 않는다
    const job = inflight.current.then(() => (requestId.current !== current ? null : force ? service.translate(body, source, target, { force: true }) : service.translate(body, source, target)))
    inflight.current = job.then(() => undefined, () => undefined)
    try {
      const translated = await job
      if (requestId.current !== current) return
      setResult(translated === null
        ? { status: 'error', message: t('번역 결과를 받지 못했습니다.') }
        : { status: 'result', text: translated.text, model: translated.model })
    } catch (error) {
      if (requestId.current !== current) return
      setResult({ status: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }, [service, effective.target, effective.sourceOverride, settings])
  const translateRef = useRef(translateNow)
  translateRef.current = translateNow
  const inputValueRef = useRef(input)
  inputValueRef.current = input

  // 언어를 바꾸면 새 쌍(설정·원문 언어가 반영된 뒤)으로 지금 글을 다시 번역한다
  useEffect(() => {
    if (!pendingLanguageChange.current) return undefined
    pendingLanguageChange.current = false
    const timer = window.setTimeout(() => { void translateRef.current(inputValueRef.current) }, 0)
    return () => window.clearTimeout(timer)
  }, [settings?.targetLanguage, sourceChoice])

  const applyPair = (pair: LanguagePair) => {
    if (settings === null) return
    const sourceChanged = pair.source !== sourceChoice
    const targetChanged = pair.target !== settings.targetLanguage
    if (!sourceChanged && !targetChanged) return
    // 번역한 적이 있는 글만 다시 번역한다(빈 입력을 괜히 보내지 않는다)
    pendingLanguageChange.current = result.status !== 'idle' && input.trim() !== ''
    if (sourceChanged) setTranslationSource(pair.source)
    if (targetChanged) settings.onChangeTargetLanguage(pair.target)
  }
  // 방향 바꾸기: 보통 번역기처럼 번역 결과를 입력으로 옮기고 거꾸로 번역한다(결과가 없으면 언어만 바꾼다)
  const swap = () => {
    const pair = swapPair(sourceChoice, target, detected)
    if (pair === null) return
    if (result.status === 'result' && result.text.trim() !== '') {
      setInput(result.text)
      inputValueRef.current = result.text
    }
    applyPair(pair)
  }

  const onInputKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (imeKey(event)) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      if (!pending) void translateNow(input, true)
    }
  }
  // 고정된 창이라 Esc 는 닫지 않고 글쓰기 칸에서 포커스를 뺀다: 열 때 포커스가 있던 곳이 남아 있으면 그곳으로, 없으면 그냥 뺀다
  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || imeKey(event)) return
    event.stopPropagation()
    if (!restoreFocus() && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const copy = () => {
    if (result.status !== 'result') return
    void navigator.clipboard?.writeText(result.text)
    announceAction(t('번역을 복사했습니다'))
  }
  const insertSelection = () => {
    const body = normalizeSelectionText(selection)
    setInput(body)
    inputValueRef.current = body
    seenSelection.current = body
    setNotice(null)
    setResult({ status: 'idle' })
    requestId.current += 1
    inputRef.current?.focus()
  }
  // 붙여 넣은 글: 줄바꿈을 이어 한 줄(문단 나눔만 빈 줄 하나)로 만들어 커서 자리에 넣는다. 직접 친 Enter 는 그대로 줄바꿈이다
  const onInputPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData('text/plain')
    if (pasted === '') return
    event.preventDefault()
    const joined = normalizeSelectionText(pasted)
    const area = event.currentTarget
    // 실행 취소(Ctrl+Z)가 되도록 브라우저의 글 넣기 명령을 먼저 쓴다(input 이벤트로 onChange 가 불린다)
    let inserted = false
    try { inserted = typeof document.execCommand === 'function' && document.execCommand('insertText', false, joined) } catch { inserted = false }
    if (inserted) return
    // 명령을 쓸 수 없으면 값을 직접 바꾸고 커서를 넣은 글 뒤로 옮긴다
    const start = area.selectionStart
    const end = area.selectionEnd
    pendingCaret.current = start + joined.length
    onInputChange(area.value.slice(0, start) + joined + area.value.slice(end))
  }
  const pendingCaret = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (pendingCaret.current === null) return
    inputRef.current?.setSelectionRange(pendingCaret.current, pendingCaret.current)
    pendingCaret.current = null
  }, [input])
  // 글을 고치면 번역 중이던 옛 글의 결과는 버린다(늦게 와서 새 글 옆에 보이지 않게)
  const onInputChange = (value: string) => {
    setInput(value)
    inputValueRef.current = value
    seenSelection.current = ''
    setNotice(null)
    if (result.status === 'pending') {
      requestId.current += 1
      setResult({ status: 'idle' })
    }
  }

  // ── 자동 번역 ──
  const auto = stored.autoTranslate
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  // 마우스 단추를 누르고 있는 동안(글을 고르는 중)은 번역하지 않는다
  const pointerHeld = useRef(false)
  useEffect(() => {
    const down = (event: PointerEvent) => { if (event.button === 0) pointerHeld.current = true }
    const up = () => { pointerHeld.current = false }
    // 단추를 놓는 신호를 놓쳤어도(창 밖에서 놓음) 단추 없이 움직이면 풀린다
    const move = (event: PointerEvent) => { if (event.buttons === 0) pointerHeld.current = false }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    document.addEventListener('pointermove', move, true)
    window.addEventListener('blur', up)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
      document.removeEventListener('pointermove', move, true)
      window.removeEventListener('blur', up)
    }
  }, [])
  // 켜는 순간 쓰던 글이 있으면, 이미 골라 둔 문서 글이 그 글을 덮지 않게 이미 다룬 것으로 친다
  useEffect(() => {
    if (auto && inputValueRef.current.trim() !== '') seenSelection.current = normalizeSelectionText(selectionRef.current)
  }, [auto])
  // 새로 고른 글: 입력칸을 바꾸고, 선택이 잠잠해지면(그리고 마우스 단추를 놓으면) 번역한다. 빈 선택 · 같은 글은 건너뛴다
  useEffect(() => {
    if (!auto) return undefined
    const body = normalizeSelectionText(selection)
    if (body === '' || body === seenSelection.current) return undefined
    let timer = 0
    const fire = () => {
      if (pointerHeld.current) { timer = window.setTimeout(fire, POINTER_POLL_MS); return }
      seenSelection.current = body
      setInput(body)
      inputValueRef.current = body
      if (body.length > AUTO_TRANSLATE_MAX_CHARS) {
        requestId.current += 1
        setResult({ status: 'idle' })
        setNotice(t('글이 길어 자동으로 번역하지 않습니다. 번역을 눌러 주세요.'))
        return
      }
      void translateRef.current(body, true)
    }
    timer = window.setTimeout(fire, AUTO_SELECTION_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [selection, auto])
  // 쓰거나 붙여 넣은 글: 잠시 멈추면 번역한다
  useEffect(() => {
    if (!auto) return undefined
    const body = normalizeTypedText(input)
    if (body === '' || body === lastBody.current || body.length > AUTO_TRANSLATE_MAX_CHARS) return undefined
    const timer = window.setTimeout(() => { void translateRef.current(inputValueRef.current, true) }, AUTO_TYPING_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [input, auto])

  // 키 · 명령으로 열었으면(이미 떠 있을 때 포함) 입력칸에 포커스를 둔다
  useEffect(() => {
    const focus = () => { if (consumeTranslatorFocus()) inputRef.current?.focus() }
    focus()
    return subscribeTranslatorFocus(focus)
  }, [])

  // 닫히면 진행 중인 요청 결과는 버린다. 닫는 단추가 눌려 있던 포커스가 사라졌으면(body) 열기 전의 포커스 자리로 돌려준다
  useEffect(() => () => {
    requestId.current += 1
    const active = document.activeElement
    if (active === null || active === document.body) restoreRef.current()
  }, [])

  const notConfigured = (result.status === 'error' && isTranslationNotConfigured(result.message)) || service === null

  // 머리 줄 끌기 · 오른쪽 아래 모서리 크기 바꾸기. 창 밖으로는 나가지 않는다
  const begin = (mode: Gesture['mode']) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (mode === 'move' && isDragExempt(event.target))) return
    event.preventDefault()
    gesture.current = { mode, startX: event.clientX, startY: event.clientY, box: placed }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* 포인터를 잡지 못해도 끌기는 된다 */ }
  }
  const drag = (event: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current
    if (g === null) return
    const dx = event.clientX - g.startX
    const dy = event.clientY - g.startY
    const area = { ...bounds, top: TOPBAR_HEIGHT_PX }
    if (g.mode === 'move') {
      setDraft(placePanel({ x: g.box.x + dx, y: g.box.y + dy, w: g.box.w, h: g.box.h }, area))
    } else {
      const w = Math.min(Math.max(g.box.w + dx, PANEL_MIN_WIDTH), bounds.width - g.box.x - 6)
      const h = Math.min(Math.max(g.box.h + dy, PANEL_MIN_HEIGHT), bounds.height - g.box.y - 6)
      setDraft(placePanel({ x: g.box.x, y: g.box.y, w, h }, area))
    }
  }
  const end = (event: ReactPointerEvent<HTMLElement>) => {
    const finished = gesture.current
    if (finished === null) return
    gesture.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* 이미 놓였다 */ }
    // 옮기기만 했으면 크기는 건드리지 않는다(작은 창에서 줄여 그린 크기가 저장된 크기를 덮지 않게)
    if (draft !== null) updateTranslatorWindow(finished.mode === 'move' ? { x: draft.x, y: draft.y } : { x: draft.x, y: draft.y, w: draft.w, h: draft.h })
    setDraft(null)
  }

  return (
    <div
      className="translator-window"
      role="dialog"
      aria-modal="false"
      aria-label={t('번역기')}
      ref={windowRef}
      style={{ left: placed.x, top: placed.y, width: placed.w, height: placed.h }}
      onKeyDown={onPanelKey}
    >
      <div
        className="translator-window-head"
        onPointerDown={begin('move')}
        onPointerMove={drag}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <Translate size={16} aria-hidden="true" />
        <span className="translator-window-title">{t('번역기')}</span>
        {service === null || service.providerLabel === '' ? null : <span className="translator-panel-provider">{service.providerLabel}</span>}
        <button type="button" className="translator-window-close" aria-label={t('번역기 닫기')} title={t('닫기')} onClick={() => updateTranslatorWindow({ open: false })}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    <div
      className="translator-panel"
      role="region"
      aria-label={t('번역기')}
    >
      <div className="translator-panel-langs">
        <TranslationLanguageBar
          source={sourceChoice}
          target={target}
          detected={detected}
          disabled={pending || settings === null}
          onSourceChange={(code) => applyPair(pickSource({ source: sourceChoice, target }, code))}
          onTargetChange={(code) => applyPair(pickTarget({ source: sourceChoice, target }, code))}
          onSwap={swap}
        />
        {selection.trim() === '' ? null : (
          <button
            type="button"
            className="translator-panel-button translator-panel-insert"
            title={t('문서에서 고른 글을 입력칸에 넣습니다')}
            onPointerDown={keepSelection}
            onMouseDown={keepSelection}
            onClick={insertSelection}
          >
            <TextAa size={13} aria-hidden="true" />
            {t('선택한 글 넣기')}
          </button>
        )}
      </div>

      <textarea
        ref={inputRef}
        className="translator-panel-input"
        aria-label={t('번역할 글')}
        placeholder={t('번역할 글을 쓰거나 붙여 넣으세요')}
        value={input}
        spellCheck={false}
        onChange={(event) => onInputChange(event.target.value)}
        onKeyDown={onInputKey}
        onPaste={onInputPaste}
      />

      <div className="translator-panel-actions">
        <button
          type="button"
          className="translator-panel-button translator-panel-primary"
          aria-disabled={pending || input.trim() === ''}
          title={t('번역 (Ctrl+Enter)')}
          onPointerDown={keepSelection}
          onMouseDown={keepSelection}
          onClick={() => { if (!pending && input.trim() !== '') void translateNow(input, true) }}
        >
          <Translate size={13} aria-hidden="true" />
          {t('번역')}
        </button>
        <span className="translator-panel-hint">Ctrl+Enter</span>
        <span className="translator-panel-spacer" />
        <button
          type="button"
          className="translator-panel-button translator-panel-toggle"
          aria-pressed={auto}
          title={t('켜 두면 문서에서 고른 글과 쓴 글을 바로 번역합니다')}
          onPointerDown={keepSelection}
          onMouseDown={keepSelection}
          onClick={() => updateTranslatorWindow({ autoTranslate: !auto })}
        >
          <Lightning size={13} weight={auto ? 'fill' : 'regular'} aria-hidden="true" />
          {t('자동 번역')}
        </button>
        {result.status === 'error' ? (
          <button type="button" className={`translator-panel-button${notConfigured ? ' translator-panel-primary' : ''}`} onClick={() => window.dispatchEvent(new Event(OPEN_TRANSLATION_SETTINGS_EVENT))}>
            {t('번역 설정 열기')}
          </button>
        ) : null}
        {result.status === 'error' ? (
          <button type="button" className="translator-panel-button" aria-disabled={input.trim() === ''} onPointerDown={keepSelection} onMouseDown={keepSelection} onClick={() => { if (input.trim() !== '') void translateNow(input, true, true) }}>
            <ArrowClockwise size={13} aria-hidden="true" />
            {t('다시')}
          </button>
        ) : null}
        <span className="translator-panel-spacer" />
        <button type="button" className="translator-panel-button" aria-disabled={result.status !== 'result'} onPointerDown={keepSelection} onMouseDown={keepSelection} onClick={copy}>
          <Copy size={13} aria-hidden="true" />
          {t('복사')}
        </button>
      </div>

      <div className="translator-panel-result" aria-live="polite">
        {result.status === 'result' ? (
          <div className="translator-panel-translation" role="group" aria-label={t('번역 결과')} lang={target}>
            {result.text.split(/\n{2,}/u).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </div>
        ) : null}
        {pending ? <p className="translator-panel-status" role="status">{t('번역 중…')}</p> : null}
        {notice !== null && !pending ? <p className="translator-panel-status" role="status">{notice}</p> : null}
        {notConfigured && result.status !== 'error' ? (
          <p className="translator-panel-error" role="alert">{t('번역기가 설정되지 않았습니다. 설정에서 번역기를 고르세요. 키 없이 쓰는 Google 번역도 있습니다.')}</p>
        ) : null}
        {result.status === 'error' ? (
          notConfigured
            ? <p className="translator-panel-error" role="alert">{t('번역기가 설정되지 않았습니다. 설정에서 번역기를 고르세요. 키 없이 쓰는 Google 번역도 있습니다.')}</p>
            : <p className="translator-panel-error" role="alert">{t('번역 실패: {message}', { message: friendlyError(result.message) })}</p>
        ) : null}
      </div>
    </div>
      <div
        className="translator-window-resize"
        role="separator"
        aria-label={t('번역기 크기 바꾸기')}
        onPointerDown={begin('resize')}
        onPointerMove={drag}
        onPointerUp={end}
        onPointerCancel={end}
      />
    </div>
  )
}
