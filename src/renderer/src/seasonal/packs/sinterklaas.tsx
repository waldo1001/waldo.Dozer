import { pepernotenSpec, svgMaskUrl } from '../canvas'
import type { PackArt } from './index'

/** Slice 165d B4: the mitre of the mockup on the top left of the 22 px mark. Its top sits at -9 (the mockup's -15 would clip in the 38 px strip) and it is 11 x 16 px instead of 14 x 20, so it covers little of the mark. */
function Mitre(): React.JSX.Element {
  return (
    <svg className="season-deco" style={{ left: 5, top: -9, width: 11, height: 16 }} viewBox="0 0 24 34">
      <path d="M2 32 L2 14 C2 6 8 2 12 0 C16 2 22 6 22 14 L22 32 Z" fill="#b8323a" />
      <path d="M2 26 H22" stroke="#e9c46a" strokeWidth="2.5" />
      <path d="M12 6 V22 M7 12 H17" stroke="#e9c46a" strokeWidth="2.5" />
    </svg>
  )
}

/** The bishop's staff of the mockup, drawn with currentColor only (a mask carries no colour). */
const STAFF = '<path d="M10 25 V8 C10 3 15 2 16 5 C17 8 14 9 13 8" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>'

export const sinterklaas: PackArt = {
  MarkObject: Mitre,
  edge: null,
  backdrop: pepernotenSpec as PackArt['backdrop'],
  symbolMask: svgMaskUrl('0 0 20 26', STAFF),
  symbolMotion: 'season-wobble',
  snowCap: false
}
