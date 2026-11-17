import { describe, expect, it } from 'vitest'
import { hasSavedToLine, imageContentCount, imageModelLines, imageToolNames, mayApprove } from '../scripts/probe-copilot-image'
import { liveModeConflict } from '../scripts/probe-copilot-handover'

describe('probe-copilot-image helpers', () => {
  it('prints each image model with its availability', () => {
    const lines = imageModelLines({ imageModels: [{ id: 'img-1', name: 'Image One', isDefault: true, availability: 'unavailable', supportedOperations: ['generate', 'edit'] }] })
    expect(lines).toEqual(['image model img-1 (Image One); default yes; availability unavailable; operations generate,edit'])
  })
  it('says when the runtime sends no image models', () => {
    expect(imageModelLines({ models: [] })).toEqual(['imageModels absent'])
    expect(imageModelLines({ imageModels: [] })).toEqual(['imageModels empty'])
  })
  it('finds image tools by name', () => {
    expect(imageToolNames({ tools: [{ name: 'view' }, { name: 'image_generation' }, { name: 'bash' }] })).toEqual(['image_generation'])
    expect(imageToolNames({})).toEqual([])
  })
  it('approves only a read, memory and the image_generation custom tool, never a shell, a write, an MCP call, a URL, a path, a hook, an unknown kind or another custom tool', () => {
    for (const kind of ['shell', 'write', 'mcp', 'url', 'path', 'hook', 'something-new', '']) expect(mayApprove({ kind })).toBe(false)
    expect(mayApprove({ kind: 'custom-tool', toolName: 'other_tool' })).toBe(false)
    expect(mayApprove({ kind: 'custom-tool' })).toBe(false)
    expect(mayApprove({ kind: 'custom-tool', toolName: 'image_generation' })).toBe(true)
    expect(mayApprove({ kind: 'read' })).toBe(true)
    expect(mayApprove({ kind: 'memory' })).toBe(true)
  })
  it('counts the inline image contents of a tool result, never their data', () => {
    expect(imageContentCount({ result: { contents: [{ type: 'image', data: 'x' }, { type: 'text', text: 'y' }, { type: 'image', data: 'z' }] } })).toBe(2)
    expect(imageContentCount({ result: {} })).toBe(0)
    expect(imageContentCount({})).toBe(0)
  })
  it('says whether the result text has a saved_to line, yes or no only', () => {
    expect(hasSavedToLine({ result: { content: 'Generated 1 image.\nsaved_to: /x/images/image-1.png' } })).toBe(true)
    expect(hasSavedToLine({ result: { contents: [{ type: 'text', text: 'saved_to: /y.png' }] } })).toBe(true)
    expect(hasSavedToLine({ result: { content: 'Generated 1 image.' } })).toBe(false)
    expect(hasSavedToLine({})).toBe(false)
  })
  it('counts --live-image as a live mode', () => {
    expect(liveModeConflict(['--live-image', '--live-setup'])).toBe(true)
    expect(liveModeConflict(['--live-image'])).toBe(false)
  })
})
