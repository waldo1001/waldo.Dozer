/**
 * Slice 153: the pure parts of editing a text file, shared by main (which decides what can be edited and writes the bytes) and the renderer
 * (which holds the editor text). The editor always works on LF text without a BOM; the file's own line ending and BOM are kept aside in
 * an `EditFormat` and put back when saving (decision 1751 / P11).
 */
export interface EditFormat {
  eol: 'lf' | 'crlf'
  bom: boolean
}

const BOM = '\uFEFF'

/** `\uFEFF` first; CRLF when `\r\n` outnumbers bare `\n`, else LF; `loneCr` when a `\r` is not followed by `\n`. */
export function detectFormat(text: string): EditFormat & { loneCr: boolean } {
  let crlf = 0
  let lf = 0
  let loneCr = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 0x0d) {
      if (text.charCodeAt(i + 1) === 0x0a) {
        crlf++
        i++
      } else {
        loneCr = true
      }
    } else if (c === 0x0a) {
      lf++
    }
  }
  return { eol: crlf > lf ? 'crlf' : 'lf', bom: text.startsWith(BOM), loneCr }
}

/** File text -> editor text: strips a leading BOM when `format.bom`, turns `\r\n` into `\n`. */
export function toEditorText(text: string, format: EditFormat): string {
  const body = format.bom && text.startsWith(BOM) ? text.slice(1) : text
  return body.replace(/\r\n/g, '\n')
}

/** Editor text -> file text: any `\r\n` or `\r` first becomes `\n`, then `\n` becomes `\r\n` when `eol` is 'crlf', then a BOM is put in front when `bom`. */
export function toFileText(text: string, format: EditFormat): string {
  const lf = text.replace(/\r\n?/g, '\n')
  const body = format.eol === 'crlf' ? lf.replace(/\n/g, '\r\n') : lf
  return format.bom ? BOM + body : body
}
