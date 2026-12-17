import { sparklesSpec, svgMaskUrl } from '../canvas'
import type { PackArt } from './index'

/** Slice 165b B4: the party hat of the mockup, rotated 14 degrees, on the top right of the 22 px mark. P14: the pompom is champagne, no gold. */
function PartyHat(): React.JSX.Element {
  return (
    <svg className="season-deco" style={{ left: 9, top: -8, width: 14, height: 18, transform: 'rotate(14deg)' }} viewBox="0 0 20 26">
      <path d="M10 2 L18 24 H2 Z" fill="#4f7cac" />
      <path d="M6 13 L14 13 M4 19 L16 19" stroke="#f4f1ea" strokeWidth="2" />
      <circle cx="10" cy="2.5" r="2.5" fill="#f3e6c4" />
    </svg>
  )
}

/** The four-point sparkle of the mockup, drawn with currentColor only (a mask carries no colour). */
const SPARKLE = '<path d="M0 -11 C1 -3 3 -1 11 0 C3 1 1 3 0 11 C-1 3 -3 1 -11 0 C-3 -1 -1 -3 0 -11 Z" fill="currentColor"/>'

export const newyear: PackArt = {
  MarkObject: PartyHat,
  edge: { kind: 'lights', colors: ['#f3e6c4', 'var(--accent)', '#f3e6c4', '#4f7cac'] },
  backdrop: sparklesSpec as PackArt['backdrop'],
  symbolMask: svgMaskUrl('-12 -12 24 24', SPARKLE),
  symbolMotion: 'season-pulse',
  snowCap: false
}
