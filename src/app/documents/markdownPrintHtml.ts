import { resolveImageFile } from '../../core/imageRef'
import { blockedImagePlaceholder, placeholderImages, renderFlowDocument } from '../../core/flowRender'
import { resolveRelativePath } from '../../core/markdown'
import { loadMarkdownImage } from './MarkdownPane'

/** 편집 중인 글을 읽기 화면처럼 그린 인쇄용 HTML. 문서 옆 그림은 읽기 화면과 같은 규칙으로 읽어 붙인다 */
export async function markdownPrintHtml(text: string, path: string, vaultRoot: string | undefined): Promise<string> {
  const template = document.createElement('template')
  template.innerHTML = placeholderImages(renderFlowDocument('markdown', text).html)
  const absolutePath = /^(?:[a-z]:[\\/]|[\\/])/iu.test(path) || vaultRoot === undefined
  const filePath = absolutePath ? path : `${vaultRoot.replace(/[\\/]+$/u, '')}/${path}`
  const imageRoot = absolutePath ? filePath.replace(/[\\/][^\\/]*$/u, '') : vaultRoot
  await Promise.all([...template.content.querySelectorAll<HTMLImageElement>('img[data-md-src]')].map(async (image) => {
    const file = resolveImageFile(image.dataset.mdSrc ?? '', filePath, imageRoot, resolveRelativePath)
    const url = file === null ? null : await loadMarkdownImage(file)
    if (url === null) image.replaceWith(blockedImagePlaceholder(image.alt))
    else image.setAttribute('src', url)
  }))
  return template.innerHTML
}
