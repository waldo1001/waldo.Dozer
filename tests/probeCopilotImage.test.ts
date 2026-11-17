import { describe, expect, it } from 'vitest'
import { imageModelLines, imageToolNames, mayApprove } from '../scripts/probe-copilot-image'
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
  it('never approves a shell, a write, an MCP call or a URL', () => {
    for (const kind of ['shell', 'write', 'mcp', 'url', 'custom-tool']) expect(mayApprove(kind)).toBe(false)
    expect(mayApprove('read')).toBe(true)
  })
  it('counts --live-image as a live mode', () => {
    expect(liveModeConflict(['--live-image', '--live-setup'])).toBe(true)
    expect(liveModeConflict(['--live-image'])).toBe(false)
  })
})
