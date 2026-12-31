import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { noticeOutdated, useTabNotice } from '../src/renderer/src/browser/tabNotice'

// Slice 255, B1 (T1 to T3): the red line after a refused `+` goes away once there are fewer than 8 tabs.

describe('noticeOutdated (slice 255)', () => {
  it('T1: fewer tabs than before and below 8 is outdated', () => {
    expect(noticeOutdated(8, 7)).toBe(true)
    expect(noticeOutdated(8, 0)).toBe(true)
  })

  it('T2: the same count, or more tabs, is not (seven with an eighth starting keeps the line)', () => {
    for (const [previous, current] of [[8, 8], [7, 8], [7, 7], [0, 0], [0, 1]] as const) expect(noticeOutdated(previous, current)).toBe(false)
  })
})

describe('useTabNotice (slice 255)', () => {
  it('T3: starts without a notice and gives a setter', () => {
    let got: ReturnType<typeof useTabNotice> | undefined
    function Probe(): null {
      got = useTabNotice(8)
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    expect(got![0]).toBeNull()
    expect(typeof got![1]).toBe('function')
  })
})
