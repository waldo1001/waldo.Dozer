import { describe, expect, it } from 'vitest'
import { mirrorStyle } from '../src/renderer/src/chat/caretRow'

const src: Record<string, string> = {
  boxSizing: 'border-box',
  width: '500px',
  paddingLeft: '8px',
  paddingRight: '8px',
  paddingTop: '4px',
  paddingBottom: '4px',
  borderLeftWidth: '1px',
  borderRightWidth: '1px',
  borderTopWidth: '1px',
  borderBottomWidth: '1px',
  fontSize: '13px',
  lineHeight: '18px',
  fontFamily: 'system-ui'
}

const NAMES = [
  'borderBottomWidth',
  'borderLeftWidth',
  'borderRightWidth',
  'borderTopWidth',
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'tabSize',
  'textIndent',
  'textTransform',
  'width',
  'wordSpacing'
]

describe('mirrorStyle (slice 162)', () => {
  it('M1 the width is the textarea clientWidth, not the copied width', () => {
    expect(mirrorStyle(src, 483).width).toBe('483px')
  })
  it('M2 box-sizing is border-box, also when the source is content-box', () => {
    expect(mirrorStyle(src, 483).boxSizing).toBe('border-box')
    expect(mirrorStyle({ ...src, boxSizing: 'content-box' }, 483).boxSizing).toBe('border-box')
  })
  it('M3 the four border widths are 0px', () => {
    const m = mirrorStyle(src, 483)
    for (const k of ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']) expect(m[k]).toBe('0px')
  })
  it('M4 paddings and font properties stay as copied', () => {
    const m = mirrorStyle(src, 483)
    for (const k of ['paddingLeft', 'paddingRight', 'fontSize', 'lineHeight', 'fontFamily']) expect(m[k]).toBe(src[k])
  })
  it('M5 a name missing from the source is an empty string', () => {
    expect(mirrorStyle(src, 483).letterSpacing).toBe('')
  })
  it('M6 the result has exactly the 20 copied names', () => {
    expect(Object.keys(mirrorStyle(src, 483)).sort()).toEqual(NAMES)
  })
})
