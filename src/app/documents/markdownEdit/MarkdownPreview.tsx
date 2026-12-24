import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { restoreDocumentStyles } from '../../runtimeStyle'
import { blockedImagePlaceholder, placeholderImages } from '../../../core/flowRender'
import { renderMarkdownWithLines } from '../../../core/markdown'
import { type MarkdownThemeId } from '../../../core/markdownTheme'
import { t } from '../../../i18n'
import { useMarkdownImageViewer } from '../MarkdownImageViewer'
import { MarkdownScrollbar } from '../MarkdownScrollbar'
import { useZoomAnchor } from '../useZoomAnchor'
import { useDomHeadings } from './scrollHeadings'
import { makeImageResolver } from './MarkdownWysiwyg'
import { markdownThemeVars } from '../../../core/markdownTheme'

/** 나란히 보기의 오른쪽: 읽기 화면과 같은 글을 그대로 보여 준다(고칠 수 없다). 고친 글이 멎은 뒤에 다시 그린다 */
export interface MarkdownPreviewProps {
  readonly text: string
  readonly path: string
  readonly vaultRoot: string
  readonly theme: MarkdownThemeId
  readonly zoom: number
  readonly title: string
  readonly articleRef: MutableRefObject<HTMLElement | null>
  /** Ctrl+휠 배율의 포인터 자리(useZoomAnchor) */
  readonly zoomPointerRef?: MutableRefObject<{ readonly x: number; readonly y: number } | null>
  readonly onScroll: () => void
}

const PREVIEW_DELAY_MS = 120

export function MarkdownPreview({ text, path, vaultRoot, theme, zoom, title, articleRef, onScroll, zoomPointerRef }: MarkdownPreviewProps) {
  const fallbackPointer = useRef<{ readonly x: number; readonly y: number } | null>(null)
  useZoomAnchor(articleRef, zoom, zoomPointerRef ?? fallbackPointer)
  const [shown, setShown] = useState(text)
  const imageViewer = useMarkdownImageViewer()
  useEffect(() => {
    const handle = window.setTimeout(() => setShown(text), PREVIEW_DELAY_MS)
    return () => window.clearTimeout(handle)
  }, [text])
  const html = useMemo(() => placeholderImages(renderMarkdownWithLines(shown)), [shown])
  const headings = useDomHeadings(articleRef, zoom)
  useLayoutEffect(() => { if (articleRef.current !== null) restoreDocumentStyles(articleRef.current) }, [html, articleRef])
  const resolve = useMemo(() => makeImageResolver(path, vaultRoot), [path, vaultRoot])
  useEffect(() => {
    const article = articleRef.current
    if (article === null) return undefined
    let alive = true
    for (const image of article.querySelectorAll<HTMLImageElement>('img[data-md-src]')) {
      void resolve(image.dataset.mdSrc ?? '').then((url) => {
        if (!alive || !image.isConnected) return
        if (url === null) image.replaceWith(blockedImagePlaceholder(image.alt))
        else image.src = url
      })
    }
    return () => { alive = false }
  }, [html, resolve, articleRef])
  return (
    <div className="markdown-pane-host md-preview-host" data-markdown-theme={theme} data-md-edit="preview" style={markdownThemeVars(theme, zoom)}>
      <article
        ref={articleRef}
        className="markdown-pane md-preview-article"
        aria-label={t('{title} 미리보기', { title })}
        onScroll={onScroll}
        onPointerDown={imageViewer.onPointerDown}
        onClick={(event) => {
          // 미리보기의 링크는 열지 않는다(화면이 바뀌지 않게)
          if (event.target instanceof Element && event.target.closest('a') !== null) { event.preventDefault(); return }
          imageViewer.openFromClick(event, articleRef.current)
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <MarkdownScrollbar scrollRef={articleRef} headings={headings} measureKey={zoom} />
      {imageViewer.element}
    </div>
  )
}

