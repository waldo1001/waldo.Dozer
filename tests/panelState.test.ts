import { describe, expect, it } from 'vitest'
import { clampPanelWidth, matchPanelShortcut, panelShownWidth, mergeBroadcast, PANEL_STORAGE_KEY, panelKeyToggles, panelVisible, parsePanelState } from '../src/renderer/src/panel/panelState'

const DEFAULT = { open: false, width: 340, tab: 'overview' }

describe('parsePanelState (T29)', () => {
  it('null, bad JSON and non-objects give the default', () => {
    expect(parsePanelState(null)).toEqual(DEFAULT)
    expect(parsePanelState('{nope')).toEqual(DEFAULT)
    expect(parsePanelState('42')).toEqual(DEFAULT)
    expect(parsePanelState('null')).toEqual(DEFAULT)
  })
  it('clamps the width and maps a missing or unknown tab to overview (P17)', () => {
    expect(parsePanelState('{"open":true,"width":9999,"tab":"files"}')).toEqual({ open: true, width: 9999, tab: 'files' })
    expect(parsePanelState('{"open":true,"width":10}')).toEqual({ open: true, width: 260, tab: 'overview' })
    expect(parsePanelState('{"tab":"nope"}').tab).toBe('overview')
    expect(parsePanelState('{"tab":7}').tab).toBe('overview')
    expect(parsePanelState(null).tab).toBe('overview')
  })
  it('keeps each valid stored tab', () => {
    expect(parsePanelState('{"tab":"overview"}').tab).toBe('overview')
    expect(parsePanelState('{"tab":"files"}').tab).toBe('files')
    expect(parsePanelState('{"tab":"terminal"}').tab).toBe('terminal')
  })
  it('T38 (slice 112b): the browser tab is a valid stored tab', () => {
    expect(parsePanelState('{"open":true,"width":340,"tab":"browser"}').tab).toBe('browser')
  })
  it('slice 209: the schedules tab is a valid stored tab', () => {
    expect(parsePanelState('{"open":true,"width":340,"tab":"schedules"}').tab).toBe('schedules')
  })
  it('wrong types fall back per field', () => {
    expect(parsePanelState('{"open":"yes","width":"wide"}')).toEqual(DEFAULT)
  })
  it('keeps a valid state', () => {
    expect(parsePanelState('{"open":true,"width":400,"tab":"terminal"}')).toEqual({ open: true, width: 400, tab: 'terminal' })
  })
  it('the storage key is dozer.panel', () => {
    expect(PANEL_STORAGE_KEY).toBe('dozer.panel')
  })
})

describe('mergeBroadcast (P18)', () => {
  it('takes open and width from the other pane and keeps its own tab', () => {
    expect(mergeBroadcast({ open: false, width: 300, tab: 'files' }, { open: true, width: 400, tab: 'terminal' })).toEqual({ open: true, width: 400, tab: 'files' })
  })
})

describe('clampPanelWidth', () => {
  it('rounds and clamps to 260..640', () => {
    expect(clampPanelWidth(100)).toBe(260)
    expect(clampPanelWidth(1500)).toBe(1500)
    expect(clampPanelWidth(300.6)).toBe(301)
    // The chat keeps 320 and the edge 6: a 1500 view leaves at most 1174.
    expect(clampPanelWidth(1500, 1500)).toBe(1174)
    expect(clampPanelWidth(100, 400)).toBe(260)
  })
})

describe('panelVisible', () => {
  it('needs open and room for chat (320), the panel at its minimum (260) and the edge (6)', () => {
    expect(panelVisible(true, 340, 585)).toBe(false)
    expect(panelVisible(true, 340, 586)).toBe(true)
    expect(panelVisible(true, 340, 666)).toBe(true)
    expect(panelVisible(true, 2000, 900)).toBe(true)
    expect(panelVisible(false, 340, 2000)).toBe(false)
  })

  it('a wide panel narrows to the room the view has instead of hiding', () => {
    expect(panelShownWidth(2000, 900)).toBe(574)
    expect(panelShownWidth(340, 900)).toBe(340)
    expect(panelShownWidth(340, 500)).toBe(260)
  })
})

describe('matchPanelShortcut', () => {
  const key = (over: Partial<{ key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({
    key: '\\',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...over
  })
  it('only plain Cmd+\\', () => {
    expect(matchPanelShortcut(key({ metaKey: true }))).toBe(true)
    expect(matchPanelShortcut(key({ metaKey: true, shiftKey: true }))).toBe(false)
    expect(matchPanelShortcut(key({ ctrlKey: true }))).toBe(false)
    expect(matchPanelShortcut(key({ metaKey: true, altKey: true }))).toBe(false)
    expect(matchPanelShortcut(key({ metaKey: true, key: 'k' }))).toBe(false)
  })
})

describe('panelKeyToggles (slice 21b: Cmd+\\ acts on the focused pane only)', () => {
  const cmdBackslash = { key: '\\', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }
  it('toggles only while the pane owns the shortcuts', () => {
    expect(panelKeyToggles(cmdBackslash, true)).toBe(true)
    expect(panelKeyToggles(cmdBackslash, false)).toBe(false)
  })
  it('still needs plain Cmd+\\', () => {
    expect(panelKeyToggles({ ...cmdBackslash, shiftKey: true }, true)).toBe(false)
  })
})
