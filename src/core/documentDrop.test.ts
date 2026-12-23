import { describe, expect, it } from 'vitest'
import { convertedPdfNames, partitionDroppedDocumentPaths } from './documentDrop'

describe('partitionDroppedDocumentPaths', () => {
  it('accepts supported documents once without changing their original paths', () => {
    expect(partitionDroppedDocumentPaths([
      'C:\\Docs\\A.PDF',
      'C:\\Docs\\a.pdf',
      'C:\\Docs\\notes.Markdown',
      'C:\\Docs\\draft.MD',
      'C:\\Docs\\image.png',
    ])).toEqual({
      accepted: [
        'C:\\Docs\\A.PDF',
        'C:\\Docs\\notes.Markdown',
        'C:\\Docs\\draft.MD',
      ],
      rejected: ['C:\\Docs\\image.png'],
    })
  })

  it('rejects empty and directory-looking values', () => {
    expect(partitionDroppedDocumentPaths([
      '',
      '   ',
      'C:\\Docs\\',
      '/home/user/docs/',
      'C:\\Docs\\report.pdf',
    ])).toEqual({
      accepted: ['C:\\Docs\\report.pdf'],
      rejected: ['', '   ', 'C:\\Docs\\', '/home/user/docs/'],
    })
  })
})

describe('partitionDroppedDocumentPaths · text formats', () => {
  it('txt·html·xml 도 받고, 그 밖의 형식은 거른다', () => {
    expect(partitionDroppedDocumentPaths([
      'C:\\Docs\\a.TXT', 'C:\\Docs\\b.log', 'C:\\Docs\\c.html', 'C:\\Docs\\d.XML', 'C:\\Docs\\e.pptx', 'C:\\Docs\\f.docx', 'C:\\Docs\\cmd',
    ])).toEqual({
      accepted: ['C:\\Docs\\a.TXT', 'C:\\Docs\\b.log', 'C:\\Docs\\c.html', 'C:\\Docs\\d.XML', 'C:\\Docs\\e.pptx'],
      rejected: ['C:\\Docs\\f.docx', 'C:\\Docs\\cmd'],
    })
  })
})

describe('convertedPdfNames', () => {
  it('이름이 같은 PowerPoint 는 번호를 붙여 서로 덮지 않는다', () => {
    expect(convertedPdfNames(['C:\\a\\deck.ppt', 'C:\\b\\Deck.pptx', 'C:\\a\\other.pptx']).map((item) => item.name))
      .toEqual(['deck.pdf', 'Deck (2).pdf', 'other.pdf'])
  })
})
