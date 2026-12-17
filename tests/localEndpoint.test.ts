import { describe, expect, it } from 'vitest'
import { labelFor, normalizeBaseUrl, validateLocalEndpoint } from '../src/main/local/endpoint'
import type { LocalEndpoint } from '../src/shared/contracts'

// Slice 186a, B2 and B3.5: the address, the stored endpoint and the automatic label. No network, no files.
const ADDRESS = 'The address must look like http://host:port.'
const ok: LocalEndpoint = { baseUrl: 'http://waldomacmini2:11434', model: 'qwen3.8:27b-mlx', token: 'ollama', contextWindow: 65536 }

describe('normalizeBaseUrl', () => {
  it('trims and drops the trailing slash', () => {
    expect(normalizeBaseUrl(' http://h:11434/ ')).toBe('http://h:11434')
    expect(normalizeBaseUrl('https://example.test')).toBe('https://example.test')
  })

  it.each(['ftp://h', 'http://h/x', 'http://u:p@h', 'http://h?q', 'http://h#x', 'nonsense', '', 'http://'])('refuses %j with the address text', (input) => {
    expect(() => normalizeBaseUrl(input)).toThrow(ADDRESS)
  })
})

describe('labelFor', () => {
  it('is "<model> @ <host>"', () => {
    expect(labelFor('qwen3.8:27b-mlx', 'waldomacmini2', [])).toBe('qwen3.8:27b-mlx @ waldomacmini2')
  })

  it('adds 2, 3 ... when the label is taken, in any case', () => {
    const first = 'qwen3.8:27b-mlx @ waldomacmini2'
    expect(labelFor('qwen3.8:27b-mlx', 'waldomacmini2', [first.toUpperCase()])).toBe(`${first} 2`)
    expect(labelFor('qwen3.8:27b-mlx', 'waldomacmini2', [first, `${first} 2`])).toBe(`${first} 3`)
  })

  it('cuts a long model name from the end so the label has 40 characters and ends with the host', () => {
    const label = labelFor('m'.repeat(60), 'waldomacmini2', [])
    expect(label).toHaveLength(40)
    expect(label.endsWith(' @ waldomacmini2')).toBe(true)
  })

  it('stays within 40 characters with a number behind it', () => {
    const first = labelFor('m'.repeat(60), 'waldomacmini2', [])
    const second = labelFor('m'.repeat(60), 'waldomacmini2', [first])
    expect(second.length).toBeLessThanOrEqual(40)
    expect(second.endsWith(' @ waldomacmini2 2')).toBe(true)
    expect(second.toLowerCase()).not.toBe(first.toLowerCase())
  })
})

describe('validateLocalEndpoint', () => {
  it('accepts a good endpoint', () => {
    expect(() => validateLocalEndpoint(ok)).not.toThrow()
  })

  it.each([
    [{ baseUrl: 'http://h/x' }, ADDRESS],
    [{ baseUrl: 'http://h:11434/' }, ADDRESS], // must already be normalized
    [{ model: '' }, 'Pick a model.'],
    [{ model: 'x'.repeat(201) }, 'Pick a model.'],
    [{ model: 'a\nb' }, 'Pick a model.'],
    [{ token: '' }, 'The token needs 1 to 500 characters.'],
    [{ token: 'x'.repeat(501) }, 'The token needs 1 to 500 characters.'],
    [{ token: 'a\tb' }, 'The token needs 1 to 500 characters.'],
    [{ contextWindow: 4095 }, 'The context window must be between 4096 and 2000000 tokens.'],
    [{ contextWindow: 2000001 }, 'The context window must be between 4096 and 2000000 tokens.'],
    [{ contextWindow: 65536.5 }, 'The context window must be between 4096 and 2000000 tokens.']
  ])('refuses %j', (patch, message) => {
    expect(() => validateLocalEndpoint({ ...ok, ...patch })).toThrow(message)
  })

  it('takes the limits themselves', () => {
    expect(() => validateLocalEndpoint({ ...ok, contextWindow: 4096 })).not.toThrow()
    expect(() => validateLocalEndpoint({ ...ok, contextWindow: 2000000, token: 'x'.repeat(500), model: 'm'.repeat(200) })).not.toThrow()
  })
})
