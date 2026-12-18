import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 190d: the Dozer logo; since slice 190e it sits in resources/ itself (the folder resources/dozer/ and its build script are gone).
const DIR = join(__dirname, '..', 'resources')

const D_PATHS = [
  '<path stroke="#d97757" d="M434 282 H512 A230 230 0 0 1 740.7 488"/>',
  '<path stroke="#3f8f8b" d="M334 230 V794"/>',
  '<path stroke="#4f7cac" d="M434 742 H512 A230 230 0 0 0 740.7 536"/>'
]
const C_PATHS = [
  'M656.7 333.3 A230 230 0 0 0 367.3 333.3',
  'M333.3 367.3 A230 230 0 0 0 333.3 656.7',
  'M367.3 690.7 A230 230 0 0 0 656.7 690.7'
]
const SEASONS = ['christmas', 'default', 'easter', 'halloween', 'newyear', 'sinterklaas']
const SVGS = ['icon.svg', ...SEASONS.map((s) => `seasonal/${s}.svg`)]
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('Dozer logo (slice 190d)', () => {
  it('has the seven SVGs and no other', () => {
    expect(existsSync(join(DIR, 'icon.svg'))).toBe(true)
    const found = existsSync(join(DIR, 'seasonal')) ? readdirSync(join(DIR, 'seasonal')).filter((f) => f.endsWith('.svg')).sort() : []
    expect(found).toEqual(SEASONS.map((s) => `${s}.svg`))
  })

  it.each(SVGS)('%s holds the three D paths and none of the C paths', (file) => {
    const svg = readFileSync(join(DIR, file), 'utf8')
    for (const p of D_PATHS) expect(svg).toContain(p)
    for (const c of C_PATHS) expect(svg).not.toContain(c)
    expect(svg).toContain('stroke-width="104"')
  })

  it('seasonal/default.svg equals icon.svg', () => {
    expect(readFileSync(join(DIR, 'seasonal', 'default.svg'), 'utf8')).toBe(readFileSync(join(DIR, 'icon.svg'), 'utf8'))
  })

  it.each(['icon.png', ...SEASONS.map((s) => `seasonal/${s}.png`)])('%s is a PNG', (file) => {
    const buf = readFileSync(join(DIR, file))
    expect(buf.subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
  })

  it('icon.icns exists and is not empty', () => {
    expect(statSync(join(DIR, 'icon.icns')).size).toBeGreaterThan(1000)
  })
})
