import { useEffect } from 'react'
import { NotePencil } from '@phosphor-icons/react'
import { t } from '../../i18n'
import { ArrowIcon } from '../../ui/icons/linkIcons'
import '../../ui/memo-link.css'
import { flashReaction } from '../workspace/paneReaction'
import { setMemoLinkHover } from '../workspace/memoLink'
import type { PaneChannel } from '../workspace/workspaceChannels'
import type { PaneId } from '../workspace/tabs'

/** 상단바 도구줄 앞의 「→ 노트 칩」이 알아야 할 것: 지금 이 문서 칸의 새 메모가 가는 노트 칸 */
export interface TopBarMemoLink {
  /** 메모를 보내는 문서 칸 */
  readonly docPane: PaneId
  /** 메모를 받는 노트 칸 */
  readonly notePane: PaneId
  /** 노트 칸 번호(트리의 칸). 떠 있는 칸이면 null */
  readonly number: number | null
  readonly channel: PaneChannel
  /** 노트의 보이는 이름 */
  readonly title: string
}

/**
 * 주인 칩(문서 칸) 바로 뒤의 「→ ●1 ✎」: 이 문서에서 새 메모가 가는 노트 칸(같은 색 칸 중 가장 최근에 만진 노트 칸).
 * 모양은 주인 칩과 같다(색 점 · 칸 번호 · 노트 아이콘). 누르면 그 노트 칸이 채널 색 윤곽으로 깜빡이고,
 * 마우스를 올린 동안은 두 칸에 윤곽이 생긴다. 같은 색에 보이는 노트 칸이 없으면 App 이 값을 주지 않아 아무것도 그리지 않는다.
 */
export function MemoLinkChip({ link }: { readonly link: TopBarMemoLink }) {
  // 칩이 사라질 때(노트 칸이 닫히거나 칸을 옮길 때) 마우스를 올린 윤곽이 남지 않게
  useEffect(() => () => setMemoLinkHover(null), [])
  const label = link.number === null ? t('메모가 가는 노트') : t('메모가 가는 노트: {n}번 칸', { n: link.number })
  return (
    <>
      <span className="topbar-link-arrow" aria-hidden="true"><ArrowIcon size={13} /></span>
      <button
        type="button"
        className="topbar-owner-chip topbar-link-chip"
        data-channel={link.channel ?? 'none'}
        data-memo-target=""
        aria-label={label}
        title={t('새 메모가 갈 노트: {name}', { name: link.title })}
        onClick={() => flashReaction(link.notePane, link.channel)}
        onPointerEnter={() => setMemoLinkHover([link.docPane, link.notePane])}
        onPointerLeave={() => setMemoLinkHover(null)}
        onBlur={() => setMemoLinkHover(null)}
      >
        <span className="topbar-owner-dot" aria-hidden="true" />
        {link.number === null ? null : <span className="topbar-owner-number">{link.number}</span>}
        <NotePencil size={16} aria-hidden="true" />
      </button>
    </>
  )
}
