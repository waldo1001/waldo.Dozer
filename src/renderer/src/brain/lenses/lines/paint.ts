import type { AccountId } from '../../../../../shared/contracts'
import type { Palette } from '../../../../../shared/themes'
import type { BrainLinkModel } from '../../model'
import { HEAD, minuteX, type LineLayout, type LineTrain } from './lines'
import type { UsageAhead } from './usageAhead'

/** The still picture is the moment 1.3 s into the animation (B5). */
export const STILL_T = 1.3

export interface LinesView {
  t: number
  moving: boolean
  palette: Palette
  railOf(id: AccountId): string
  ahead: ReadonlyMap<AccountId, UsageAhead>
  links: readonly BrainLinkModel[]
  needsOnly: boolean
}

const TAU = Math.PI * 2

/** `#rrggbb` (or `#rgb`) with an alpha; anything else is returned as it is. */
export function withAlpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

const DIM = 0.22

/**
 * B5: the rails under the trains. Main rail 7 px in the account colour, a 5 px siding in a 20 px curve for each train off the middle, a station
 * ring at the account, the track ahead with its buffer stop and ring, gaps that run beside working trains, the masts of held trains, the
 * coupling of a nested session and the dotted line of a link.
 */
export function paintLines(c: CanvasRenderingContext2D, layout: LineLayout, view: LinesView): void {
  const { palette: p, t, moving } = view
  const { L, R, cols, rows, trains } = layout
  c.clearRect(0, 0, layout.contentW, layout.contentH)
  c.setLineDash([])
  c.lineDashOffset = 0
  c.lineCap = 'butt'
  c.globalAlpha = 1

  // The hour lines down the stage.
  c.lineWidth = 1
  c.strokeStyle = withAlpha(p.text, 0.16)
  for (const m of [0, 60, 120, 180]) {
    const x = Math.round(minuteX(layout, m)) + 0.5
    c.beginPath()
    c.moveTo(x, HEAD)
    c.lineTo(x, layout.contentH)
    c.stroke()
  }

  const dimOf = (tr: LineTrain): number => (view.needsOnly && !(tr.neuron?.needsMe ?? false) ? DIM : 1)
  const at = new Map<string, LineTrain>()

  rows.forEach((row, r) => {
    const y = row.mid
    const rail = view.railOf(row.accountId)
    c.strokeStyle = rail
    c.lineWidth = 7
    c.beginPath()
    c.moveTo(L - 28, y)
    c.lineTo(L + 6, y)
    c.stroke()
    cols.forEach((col, ci) => {
      const x0 = col.x + 4
      const x1 = x0 + col.w
      const mine = trains.filter((q) => q.row === r && q.col === ci)
      if (mine.length === 0) {
        c.lineWidth = 7
        c.beginPath()
        c.moveTo(x0, y)
        c.lineTo(x1, y)
        c.stroke()
        return
      }
      for (const q of mine) {
        const off = Math.abs(q.cy - y) > 1
        const k = 16
        c.globalAlpha = dimOf(q)
        c.lineWidth = 5
        c.beginPath()
        c.moveTo(x0, y)
        if (off) {
          c.bezierCurveTo(x0 + k, y, x0 + 4, q.cy, x0 + k + 4, q.cy)
          c.lineTo(x1 - k - 4, q.cy)
          c.bezierCurveTo(x1 - 4, q.cy, x1 - k, y, x1, y)
        } else c.lineTo(x1, y)
        c.stroke()
        c.globalAlpha = 1
        at.set(q.id, q)
      }
    })

    // The station ring at the account.
    c.beginPath()
    c.arc(L - 28, y, 8, 0, TAU)
    c.fillStyle = p.bg
    c.fill()
    c.lineWidth = 4
    c.strokeStyle = rail
    c.stroke()

    // The track ahead.
    const u = view.ahead.get(row.accountId)
    if (!u) return
    const strength = u.faint ? 0.4 : 1
    const reset = u.resetAt ?? 180
    if (u.trackTo !== null) {
      c.lineWidth = 7
      c.strokeStyle = withAlpha(rail, strength)
      c.beginPath()
      c.moveTo(R + 6, y)
      c.lineTo(minuteX(layout, u.trackTo), y)
      c.stroke()
    }
    if (u.stopAt !== null) {
      const xe = minuteX(layout, u.stopAt)
      c.lineWidth = 3
      c.strokeStyle = withAlpha(p.muted, 0.8)
      c.beginPath()
      for (let x = xe + 12; x < minuteX(layout, reset) - 10; x += 9) {
        c.moveTo(x, y - 6)
        c.lineTo(x, y + 6)
      }
      c.stroke()
      c.lineWidth = 7
      c.strokeStyle = p.text
      c.beginPath()
      c.moveTo(xe, y - 13)
      c.lineTo(xe, y + 13)
      c.stroke()
    }
    if (u.resetAt !== null) {
      c.beginPath()
      c.arc(minuteX(layout, u.resetAt), y, 8, 0, TAU)
      c.fillStyle = p.bg
      c.fill()
      c.lineWidth = 4
      c.strokeStyle = rail
      c.stroke()
    }
  })

  // Gaps beside a working train: wheels turning, 14 px a second.
  c.lineWidth = 2
  c.strokeStyle = p.bg
  for (const q of trains) {
    if (q.state !== 'working' || q.folded) continue
    c.globalAlpha = dimOf(q)
    c.setLineDash([7, 9])
    c.lineDashOffset = moving ? -(t * 14) % 16 : 0
    c.beginPath()
    c.moveTo(q.x - 14, q.cy)
    c.lineTo(q.x, q.cy)
    c.moveTo(q.x + q.w, q.cy)
    c.lineTo(q.x + q.w + 14, q.cy)
    c.stroke()
  }
  c.globalAlpha = 1
  c.setLineDash([])
  c.lineDashOffset = 0

  // A nested session hangs from its parent; a link or a parent in another cell is dotted, on the right sides.
  const byNeuron = new Map([...at.values()].filter((q) => q.neuron && !q.folded).map((q) => [q.neuron!.id, q]))
  for (const q of byNeuron.values()) {
    const parent = q.neuron!.parentId === null ? undefined : byNeuron.get(q.neuron!.parentId)
    if (!parent) continue
    c.globalAlpha = Math.min(dimOf(q), dimOf(parent))
    if (parent.row === q.row && parent.col === q.col) {
      c.lineWidth = 5
      c.strokeStyle = withAlpha(p.text, 0.6)
      c.beginPath()
      c.moveTo(parent.x + 10, parent.y + parent.h)
      c.lineTo(parent.x + 10, q.cy)
      c.lineTo(q.x, q.cy)
      c.stroke()
    } else dotted(c, q, parent, p.text)
  }
  for (const l of view.links) {
    const from = byNeuron.get(l.readerId)
    const to = byNeuron.get(l.targetId)
    if (!from || !to) continue
    c.globalAlpha = Math.min(dimOf(from), dimOf(to))
    dotted(c, from, to, p.text)
  }
  c.globalAlpha = 1
  c.setLineDash([])

  // The signal: a mast in front of a held train, a lamp on it.
  for (const q of trains) {
    if (!(q.state === 'waiting' || q.state === 'error' || q.state === 'limit') || q.folded) continue
    c.globalAlpha = dimOf(q)
    const x = q.x + q.w + 13
    const y0 = q.y + 6
    c.lineWidth = 3
    c.strokeStyle = withAlpha(p.text, 0.8)
    c.beginPath()
    c.moveTo(x, y0)
    c.lineTo(x, q.cy)
    c.stroke()
    lamp(c, x, y0, q, view)
  }
  c.globalAlpha = 1
}

function dotted(c: CanvasRenderingContext2D, from: LineTrain, to: LineTrain, text: string): void {
  const x = from.x + from.w + 9
  c.lineWidth = 2
  c.setLineDash([2, 6])
  c.strokeStyle = withAlpha(text, 0.7)
  c.beginPath()
  c.moveTo(from.x + from.w, from.cy)
  c.bezierCurveTo(x + 14, from.cy, x + 14, to.cy, to.x + to.w, to.cy)
  c.stroke()
  c.setLineDash([])
}

/** The glyph of a held state, 14 across: a diamond with a bang, a square with a cross, a striped ring. */
function lamp(c: CanvasRenderingContext2D, x: number, y: number, q: LineTrain, view: LinesView): void {
  const { palette: p, t, moving } = view
  const r = 7
  if (q.state === 'waiting') {
    const lit = moving ? 0.06 + 0.24 * (0.5 + 0.5 * Math.sin((t * TAU) / 2.1)) : 0.3
    c.beginPath()
    c.arc(x, y, 17, 0, TAU)
    c.fillStyle = withAlpha(p.agents.needsFill, lit)
    c.fill()
    c.beginPath()
    c.moveTo(x, y - r)
    c.lineTo(x + r, y)
    c.lineTo(x, y + r)
    c.lineTo(x - r, y)
    c.closePath()
    c.fillStyle = p.agents.needsFill
    c.fill()
    c.lineWidth = 2
    c.strokeStyle = p.agents.needs
    c.stroke()
    c.fillStyle = p.agents.needsInk
    c.font = '700 10px sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText('!', x, y + 1)
    c.textAlign = 'start'
    c.textBaseline = 'alphabetic'
  } else if (q.state === 'error') {
    const idx = Math.abs([...q.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) | 0, 7)) % 12
    const j = moving && (t + idx) % 12 < 0.4 ? 2 : 0
    c.fillStyle = p.failed
    c.fillRect(x - r + j, y - r, r * 2, r * 2)
    const d = r * 0.45
    c.strokeStyle = p.bg
    c.lineWidth = 2.5
    c.beginPath()
    c.moveTo(x - d + j, y - d)
    c.lineTo(x + d + j, y + d)
    c.moveTo(x + d + j, y - d)
    c.lineTo(x - d + j, y + d)
    c.stroke()
  } else {
    c.save()
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.fillStyle = p.bg
    c.fill()
    c.clip()
    c.lineWidth = 2.5
    c.strokeStyle = p.muted
    c.beginPath()
    for (let k = -r * 2; k < r * 2; k += 7) {
      c.moveTo(x + k, y + r)
      c.lineTo(x + k + r * 2, y - r)
    }
    c.stroke()
    c.restore()
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.lineWidth = 2
    c.strokeStyle = p.muted
    c.stroke()
  }
}
