import { useCallback, useRef, useState } from 'react'
import { splitFrontMatter } from '../../../core/markdownFrontMatter'
import { lineAtScroll, lineForPreviewScroll, parseLineRange, previewScrollForLine, scrollOfLine, type PreviewBlock } from '../../../core/markdownScrollSync'
import { measureLineTops } from './measureLines'
import { MarkdownPreview, type MarkdownPreviewProps } from './MarkdownPreview'
import { MarkdownSourceEditor, type MarkdownSourceEditorProps } from './MarkdownSourceEditor'

/** 「나란히」: 왼쪽 원문 · 오른쪽 미리보기. 한쪽을 스크롤하면 같은 원문 줄이 다른 쪽에도 보인다 */
export interface MarkdownSplitProps {
  readonly source: Omit<MarkdownSourceEditorProps, 'onText' | 'onScroll' | 'areaRef'>
  readonly preview: Omit<MarkdownPreviewProps, 'text' | 'articleRef' | 'onScroll'>
}

/** 미리보기 블록의 자리(scrollTop 과 같은 단위). 블록마다 배율(CSS zoom)이 걸려 있어 배율이 빠진 offsetTop 은 쓰지 않는다 */
export function previewBlocks(article: HTMLElement): PreviewBlock[] {
  const blocks: PreviewBlock[] = []
  const origin = article.getBoundingClientRect().top - article.scrollTop
  for (const element of article.querySelectorAll<HTMLElement>(':scope > [data-line]')) {
    const range = parseLineRange(element.dataset.line)
    if (range === null) continue
    const rect = element.getBoundingClientRect()
    blocks.push({ from: range.from, to: range.to, top: rect.top - origin, height: rect.height })
  }
  return blocks
}

const frontLineCount = (text: string): number => (splitFrontMatter(text).front.match(/\n/gu) ?? []).length

export function MarkdownSplit({ source, preview }: MarkdownSplitProps) {
  const [text, setText] = useState('')
  const areaRef = useRef<HTMLTextAreaElement | null>(null)
  const articleRef = useRef<HTMLElement | null>(null)
  const textRef = useRef('')
  // 한쪽이 다른 쪽을 옮기고 있는 동안은 그 쪽에서 되돌아오는 스크롤을 무시한다
  const driving = useRef<'source' | 'preview' | null>(null)
  const release = useRef(0)
  const drive = (who: 'source' | 'preview', move: () => void) => {
    driving.current = who
    move()
    window.cancelAnimationFrame(release.current)
    release.current = window.requestAnimationFrame(() => window.requestAnimationFrame(() => { driving.current = null }))
  }
  const onText = useCallback((next: string) => { textRef.current = next; setText(next) }, [])
  const onSourceScroll = useCallback(() => {
    const area = areaRef.current
    const article = articleRef.current
    if (area === null || article === null || driving.current === 'source') return
    const line = lineAtScroll(measureLineTops(area, textRef.current), area.scrollTop) - frontLineCount(textRef.current)
    drive('preview', () => { article.scrollTop = previewScrollForLine(previewBlocks(article), Math.max(line, 0)) })
  }, [])
  const onPreviewScroll = useCallback(() => {
    const area = areaRef.current
    const article = articleRef.current
    if (area === null || article === null || driving.current === 'preview') return
    const line = lineForPreviewScroll(previewBlocks(article), article.scrollTop) + frontLineCount(textRef.current)
    drive('source', () => { area.scrollTop = scrollOfLine(measureLineTops(area, textRef.current), line, area.scrollHeight) })
  }, [])
  return (
    <div className="md-split" data-md-edit="split">
      <MarkdownSourceEditor {...source} onText={onText} onScroll={onSourceScroll} areaRef={areaRef} />
      <MarkdownPreview {...preview} text={text} articleRef={articleRef} onScroll={onPreviewScroll} />
    </div>
  )
}
