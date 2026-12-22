// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { keepInPane } from './useKeepInPane'

const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 10, width: right - left, height: 10, x: left, y: 0 }) as DOMRect

function bar(left: number, right: number): HTMLElement {
  const pane = document.createElement('div')
  pane.className = 'pane-body'
  pane.getBoundingClientRect = () => rect(100, 500)
  const element = document.createElement('div')
  element.getBoundingClientRect = () => rect(left, right)
  pane.append(element)
  document.body.append(pane)
  return element
}

afterEach(() => { document.body.innerHTML = '' })

describe('keepInPane', () => {
  it('칸 안에 있으면 그대로 둔다', () => {
    const element = bar(200, 400)
    keepInPane(element)
    expect(element.style.marginLeft).toBe('')
  })

  it('오른쪽으로 나간 만큼 여백 8px 를 두고 당긴다', () => {
    const element = bar(400, 600)
    keepInPane(element)
    expect(element.style.marginLeft).toBe('-108px')
  })

  it('칸보다 넓으면 왼쪽 여백 8px 에서 멈춘다', () => {
    const element = bar(150, 700)
    keepInPane(element)
    expect(element.style.marginLeft).toBe('-42px')
  })
})
