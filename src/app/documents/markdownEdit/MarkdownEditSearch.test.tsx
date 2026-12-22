// @vitest-environment jsdom
import { useRef, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { requestDocumentSearch } from '../searchRequest'
import { MarkdownEditSearch } from './MarkdownEditSearch'

function Harness({ slot }: { slot: HTMLElement }) {
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const [query, setQuery] = useState('')
  return (
    <>
      <div ref={bodyRef}><div><textarea className="md-source-area" aria-label="원문" defaultValue={'가나 다라\n가나 마바'} /></div></div>
      <MarkdownEditSearch slot={slot} bodyRef={bodyRef} query={query} onQueryChange={setQuery} layoutKey="source" />
    </>
  )
}

let slot: HTMLElement
beforeEach(() => {
  slot = document.createElement('div')
  document.body.append(slot)
  Range.prototype.getClientRects = () => [{ left: 0, top: 0, width: 10, height: 10 }] as unknown as DOMRectList
})
afterEach(() => { cleanup(); slot.remove() })

describe('MarkdownEditSearch', () => {
  it('떠도 고치던 글의 커서를 빼앗지 않고, Ctrl+F 요청이 오면 고른 글로 찾는다', async () => {
    render(<Harness slot={slot} />)
    const area = screen.getByRole('textbox', { name: '원문' })
    act(() => { area.focus() })
    expect(document.activeElement).toBe(area)
    act(() => { requestDocumentSearch('가나') })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Markdown 검색어' })))
    await waitFor(() => expect(slot.textContent).toContain('1 / 2'))
    expect(document.querySelectorAll('.md-find-box')).toHaveLength(2)
    expect(document.querySelectorAll('.md-find-box-active')).toHaveLength(1)
  })

  it('글을 고치면 결과를 다시 세고, 사라지면 칠한 상자도 치운다', async () => {
    const view = render(<Harness slot={slot} />)
    act(() => { requestDocumentSearch('가나') })
    await waitFor(() => expect(document.querySelectorAll('.md-find-box')).toHaveLength(2))
    fireEvent.input(screen.getByRole('textbox', { name: '원문' }), { target: { value: '가나' } })
    await waitFor(() => expect(document.querySelectorAll('.md-find-box')).toHaveLength(1))
    view.unmount()
    expect(document.querySelector('.md-find-layer')).toBeNull()
  })
})
