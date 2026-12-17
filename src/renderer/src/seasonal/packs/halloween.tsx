import { svgMaskUrl } from '../canvas'
import type { PackArt } from './index'

/** Slice 165d B4: the pumpkin of the mockup, left of the 22 px mark. */
function Pumpkin(): React.JSX.Element {
  return (
    <svg className="season-deco" style={{ left: -9, top: 10, width: 15, height: 14 }} viewBox="0 0 28 26">
      <path d="M14 6 V2 Q15 0 17 1" stroke="#5b7a3a" strokeWidth="2.5" fill="none" />
      <ellipse cx="9" cy="16" rx="8" ry="9" fill="#d9772b" />
      <ellipse cx="19" cy="16" rx="8" ry="9" fill="#d9772b" />
      <ellipse cx="14" cy="16" rx="7" ry="9.5" fill="#e8873a" />
    </svg>
  )
}

/** The spider of the mockup, drawn with currentColor only (a mask carries no colour). */
const SPIDER =
  '<g stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"><path d="M12 0 V8"/><path d="M6 9 L3 6 M6 13 L2 13 M6 16 L3 20 M18 9 L21 6 M18 13 L22 13 M18 16 L21 20"/></g><ellipse cx="12" cy="13" rx="5" ry="5.5" fill="currentColor"/>'

/** Halloween has no backdrop of its own: the theme's stays (B7.1). */
export const halloween: PackArt = {
  MarkObject: Pumpkin,
  edge: { kind: 'thread' },
  backdrop: null,
  symbolMask: svgMaskUrl('0 0 24 24', SPIDER),
  symbolMotion: 'season-bob',
  snowCap: false
}
