/** Slice 115 (decisions 135, 1323, 1326): Windows launchable types and the trailing dot/space trim in isOpenable. */
import { describe, expect, it } from 'vitest'
import { isOpenable } from '../src/main/files/boundary'

const WINDOWS_EXTENSIONS = [
  '.exe', '.com', '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msi', '.msp', '.msc', '.scr', '.pif', '.cpl',
  '.lnk', '.hta', '.reg', '.inf', '.appref-ms', '.application', '.appx', '.msix', '.appinstaller', '.settingcontent-ms', '.library-ms',
  '.diagcab', '.chm', '.scf', '.gadget', '.iso', '.img', '.vhd', '.vhdx'
]

describe('isOpenable on Windows launchable types', () => {
  it('lists 37 extensions', () => {
    expect(WINDOWS_EXTENSIONS).toHaveLength(37)
  })

  it.each(WINDOWS_EXTENSIONS)('%s gives Reveal only, also upper case', (ext) => {
    const expected = { openable: false, reason: `A ${ext} file runs when opened. Use Reveal.` }
    expect(isOpenable({ mode: 0o100644 }, 'x' + ext)).toEqual(expected)
    expect(isOpenable({ mode: 0o100644 }, 'X' + ext.toUpperCase())).toEqual(expected)
  })

  it('trims trailing dots and spaces before reading the extension', () => {
    const expected = { openable: false, reason: 'A .exe file runs when opened. Use Reveal.' }
    expect(isOpenable({ mode: 0o100666 }, 'setup.exe.')).toEqual(expected)
    expect(isOpenable({ mode: 0o100666 }, 'setup.exe  ')).toEqual(expected)
  })

  it('opens notes.txt. (mode 666, no execute bit)', () => {
    expect(isOpenable({ mode: 0o100666 }, 'notes.txt.')).toEqual({ openable: true, reason: null })
  })

  it('stays a blocklist: readme.md and page.html open', () => {
    expect(isOpenable({ mode: 0o100666 }, 'readme.md').openable).toBe(true)
    expect(isOpenable({ mode: 0o100666 }, 'page.html').openable).toBe(true)
  })
})
