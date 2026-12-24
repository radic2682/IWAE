import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type MutableRefObject } from 'react'
import { isImageFile } from '../../../core/markdownImage'
import { applySourceFormat, continueListOnEnter, indentOnTab, lineFormatAt, type TextState } from '../../../core/markdownSourceEdit'
import { IDLE_FORMAT_STATE, type EditorHandle, type FormatCommand, type FormatState } from './editorHandle'
import { t } from '../../../i18n'
import { MarkdownScrollbar, type ScrollbarHeading } from '../MarkdownScrollbar'
import { measureLineTops } from './measureLines'
import { letterKeyOf } from '../../../core/letterKey'
import { sourceHeadings, useSectionNav } from './scrollHeadings'

/** 「원문」: Markdown 글자를 그대로 고치는 칸. 글자 하나도 바꾸지 않고, 서식 단추는 기호를 감싸거나 끼워 넣는다 */
export interface MarkdownSourceEditorProps {
  /** 처음 올릴 파일 글 */
  readonly seed: string
  readonly autoFocus: boolean
  /** Markdown 배율(%): 글자 크기에 곱한다 */
  readonly zoom?: number
  readonly onEdit: (getText: () => string) => void
  /** 글이 바뀔 때마다(줄바꿈을 \n 으로 맞춘 글: 나란히 보기의 미리보기) */
  readonly onText?: (text: string) => void
  readonly onState: (state: FormatState) => void
  readonly onReady: (handle: EditorHandle | null) => void
  readonly onImageFiles: (files: readonly File[]) => void
  readonly onLinkKey: () => void
  /** 아래 막대의 절 이동: 지금 절 알리기 · 가자는 요청 */
  readonly onSectionsChange?: (current: number, count: number) => void
  readonly sectionRequest?: { readonly index: number; readonly nonce: number } | null
  readonly onScroll?: () => void
  readonly areaRef?: MutableRefObject<HTMLTextAreaElement | null>
}

function stateOf(text: string, start: number): FormatState {
  const line = lineFormatAt(text, start)
  return {
    ...IDLE_FORMAT_STATE,
    block: line.block ?? 'paragraph',
    bullet: line.list === 'bullet',
    number: line.list === 'number',
    task: line.list === 'task',
    quote: line.list === 'quote',
  }
}

/** 바뀐 가운데만 되돌리기 칸에 남는 방식(execCommand)으로 고친다. 안 되는 곳이면 값을 바로 바꾼다 */
export function applyTextState(area: HTMLTextAreaElement, next: TextState): void {
  const before = area.value
  if (before !== next.text) {
    let prefix = 0
    const limit = Math.min(before.length, next.text.length)
    while (prefix < limit && before.charCodeAt(prefix) === next.text.charCodeAt(prefix)) prefix += 1
    let suffix = 0
    while (suffix < limit - prefix && before.charCodeAt(before.length - 1 - suffix) === next.text.charCodeAt(next.text.length - 1 - suffix)) suffix += 1
    const inserted = next.text.slice(prefix, next.text.length - suffix)
    area.focus()
    area.setSelectionRange(prefix, before.length - suffix)
    const done = typeof document.execCommand === 'function' && (inserted === '' ? document.execCommand('delete') : document.execCommand('insertText', false, inserted))
    if (!done || area.value !== next.text) {
      area.value = next.text
      area.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  area.setSelectionRange(next.start, next.end)
}

export function MarkdownSourceEditor(props: MarkdownSourceEditorProps) {
  const { seed } = props
  const eol = /\r\n/u.test(seed) ? '\r\n' : '\n'
  const initial = useMemo(() => seed.replace(/\r\n/gu, '\n'), [seed])
  const ownRef = useRef<HTMLTextAreaElement | null>(null)
  const latest = useRef(props)
  latest.current = props
  const areaOf = (): HTMLTextAreaElement | null => ownRef.current
  // 오른쪽 막대의 제목들: 글이 바뀌면 잠깐 뒤에, 크기가 바뀌면 다시 잰다
  const [headings, setHeadings] = useState<readonly ScrollbarHeading[]>([])
  useSectionNav(ownRef, headings, props.onSectionsChange, props.sectionRequest)
  const [version, setVersion] = useState(0)
  const timer = useRef(0)
  const recompute = useCallback(() => {
    timer.current = 0
    const area = ownRef.current
    if (area === null) return
    const tops = measureLineTops(area, area.value)
    setHeadings(sourceHeadings(area.value, tops, Number.parseFloat(getComputedStyle(area).paddingTop) || 0))
    setVersion((value) => value + 1)
  }, [])
  const scheduleRecompute = useCallback(() => {
    if (timer.current !== 0) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(recompute, 200)
  }, [recompute])
  const zoom = props.zoom ?? 100
  // 배율을 바꿔도 보던 자리(스크롤 비율)를 지킨다
  const ratio = useRef(0)
  const lastZoom = useRef(zoom)
  useLayoutEffect(() => {
    const area = ownRef.current
    if (area === null || lastZoom.current === zoom) return
    lastZoom.current = zoom
    area.scrollTop = ratio.current * Math.max(area.scrollHeight - area.clientHeight, 0)
  }, [zoom])
  useEffect(() => {
    const area = ownRef.current
    recompute()
    if (area === null || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(scheduleRecompute)
    observer.observe(area)
    return () => { observer.disconnect(); window.clearTimeout(timer.current) }
  }, [initial, zoom, recompute, scheduleRecompute])
  const read = (): TextState | null => {
    const area = areaOf()
    return area === null ? null : { text: area.value, start: area.selectionStart, end: area.selectionEnd }
  }
  const publish = () => {
    const state = read()
    if (state !== null) latest.current.onState(stateOf(state.text, state.start))
  }
  const apply = (next: TextState) => {
    const area = areaOf()
    if (area === null) return
    applyTextState(area, next)
    publish()
  }
  useEffect(() => {
    const handle: EditorHandle = {
      focus: () => { areaOf()?.focus() },
      run: (command: FormatCommand) => {
        const state = read()
        if (state !== null && command !== 'link' && command !== 'image') apply(applySourceFormat(state, command))
      },
      setLink: (url) => {
        const state = read()
        if (state !== null && url.trim() !== '') apply(applySourceFormat(state, 'link', { url }))
      },
      linkAt: () => null,
      insertImage: (link, alt) => {
        const state = read()
        if (state !== null) apply(applySourceFormat(state, 'image', { imagePath: link, alt }))
      },
      placeCaret: (x, y) => {
        const area = areaOf()
        const at = document.caretPositionFromPoint?.(x, y)
        if (area !== null && at != null && at.offsetNode === area) area.setSelectionRange(at.offset, at.offset)
      },
      table: () => undefined,
      state: () => {
        const state = read()
        return state === null ? IDLE_FORMAT_STATE : stateOf(state.text, state.start)
      },
    }
    if (props.areaRef !== undefined) props.areaRef.current = ownRef.current
    latest.current.onReady(handle)
    if (latest.current.autoFocus) {
      const area = areaOf()
      area?.focus()
      area?.setSelectionRange(area.value.length, area.value.length)
    }
    latest.current.onText?.(areaOf()?.value ?? '')
    publish()
    return () => latest.current.onReady(null)
  }, [initial])

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    const state = read()
    if (state === null) return
    const mod = event.ctrlKey || event.metaKey
    if (mod && !event.altKey) {
      const key = letterKeyOf(event) ?? event.key.toLowerCase()
      const format: FormatCommand | null = !event.shiftKey && key === 'b' ? 'bold' : !event.shiftKey && key === 'i' ? 'italic' : event.shiftKey && key === 'e' ? 'code' : event.shiftKey && key === 's' ? 'strike' : null
      if (format !== null) { event.preventDefault(); apply(applySourceFormat(state, format)); return }
      if (key === 'k' && !event.shiftKey) { event.preventDefault(); latest.current.onLinkKey(); return }
      return
    }
    if (event.key === 'Tab' && !mod && !event.altKey) {
      event.preventDefault()
      apply(indentOnTab(state, event.shiftKey))
      return
    }
    if (event.key === 'Enter' && !mod && !event.shiftKey && !event.altKey) {
      const next = continueListOnEnter(state)
      if (next !== null) { event.preventDefault(); apply(next) }
    }
  }
  const imageFilesOf = (list: FileList | null | undefined): File[] => Array.from(list ?? []).filter(isImageFile)
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFilesOf(event.clipboardData.files)
    if (files.length === 0) return
    event.preventDefault()
    latest.current.onImageFiles(files)
  }
  const onDragOver = (event: DragEvent<HTMLTextAreaElement>) => {
    if (Array.from(event.dataTransfer.items).some((item) => item.kind === 'file')) event.preventDefault()
  }
  const onDrop = (event: DragEvent<HTMLTextAreaElement>) => {
    const files = imageFilesOf(event.dataTransfer.files)
    if (files.length === 0) return
    event.preventDefault()
    latest.current.onImageFiles(files)
  }
  return (
    <div className="md-source-host" data-md-edit="source">
      <textarea
        ref={ownRef}
        className="md-source-area"
        aria-label={t('Markdown 원문')}
        defaultValue={initial}
        spellCheck={false}
        wrap="soft"
        onInput={(event) => {
          const area = event.currentTarget
          latest.current.onEdit(() => (eol === '\r\n' ? area.value.replace(/\n/gu, '\r\n') : area.value))
          latest.current.onText?.(area.value)
          publish()
          scheduleRecompute()
        }}
        onKeyDown={onKeyDown}
        onKeyUp={publish}
        onClick={publish}
        onSelect={publish}
        onPaste={onPaste}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onScroll={(event) => {
          const area = event.currentTarget
          ratio.current = area.scrollTop / Math.max(area.scrollHeight - area.clientHeight, 1)
          latest.current.onScroll?.()
        }}
      />
      <MarkdownScrollbar scrollRef={ownRef} headings={headings} measureKey={version} />
    </div>
  )
}
