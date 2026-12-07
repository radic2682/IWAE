import type { ComponentProps, ReactNode } from 'react'
import { PaneTabsMenu } from '../workspace/PaneTabsMenu'
import type { PaneId } from '../workspace/tabs'
import { useDocViewPage, useMarkdownSection } from './viewStateStore'

/** 창이 보는 쪽(0부터, 없으면 0)을 읽어 아래에 넘긴다 — 쪽이 바뀌어도 이 조각만 다시 그린다 */
export function WithDocPage({ pane, children }: { readonly pane: PaneId | null; readonly children: (zeroBasedPage: number) => ReactNode }) {
  const page = useDocViewPage(pane)
  return <>{children((page ?? 1) - 1)}</>
}

/** Markdown 탭의 지금 절을 읽어 아래에 넘긴다 */
export function WithMarkdownSection({ path, children }: { readonly path: string; readonly children: (section: number) => ReactNode }) {
  return <>{children(useMarkdownSection(path))}</>
}

type PaneTabsMenuProps = ComponentProps<typeof PaneTabsMenu>

/** PDF 칸이면 제목 뒤에 「p.쪽」을 붙인 탭 줄 */
export function PaneTabsWithPage({ pane, pdfPane, ...rest }: Omit<PaneTabsMenuProps, 'secondary'> & { readonly pane: PaneId; readonly pdfPane: boolean; readonly secondary: string | null }) {
  const page = useDocViewPage(pdfPane ? pane : null)
  const secondary = pdfPane ? (page === undefined ? null : `p.${page}`) : rest.secondary
  return <PaneTabsMenu {...rest} secondary={secondary} />
}
