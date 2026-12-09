import { requestExternalLink } from '../../../bridge/external'
import { resolveMarkdownLink } from '../../../core/markdown'

/** 링크 주소가 바깥 주소(웹 · 메일)이면 그 주소, 아니면 null(문서 안 링크는 편집 중에는 열지 않는다) */
export function externalUrlOf(href: string, path: string): string | null {
  const resolved = resolveMarkdownLink(href, path.replaceAll('\\', '/'))
  return resolved?.kind === 'external' ? resolved.url : null
}

/** 읽기 화면과 같은 「외부 링크 열기」 확인 창을 거쳐 연다. 열었으면 true */
export function openMarkdownLink(href: string, path: string): boolean {
  const url = externalUrlOf(href, path)
  if (url === null) return false
  requestExternalLink(url)
  return true
}
