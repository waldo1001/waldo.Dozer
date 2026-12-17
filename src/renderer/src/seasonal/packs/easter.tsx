import { blossomsSpec, svgMaskUrl } from '../canvas'
import type { PackArt } from './index'

/** Slice 165d B4: the painted egg of the mockup, left of the 22 px mark. */
function Egg(): React.JSX.Element {
  return (
    <svg className="season-deco" style={{ left: -9, top: 10, width: 12, height: 15 }} viewBox="0 0 20 26">
      <ellipse cx="10" cy="14" rx="9" ry="11.5" fill="#a8d5c2" />
      <path d="M1.5 12 Q5 9 10 12 T18.5 12" stroke="#f4b6c2" strokeWidth="2.4" fill="none" />
      <path d="M2 17 Q6 15 10 17 T18 17" stroke="#f4f1ea" strokeWidth="2" fill="none" />
    </svg>
  )
}

/** The egg outline with one wave of the mockup, drawn with currentColor only (a mask carries no colour). */
const EGG_OUTLINE =
  '<ellipse cx="10" cy="14" rx="9" ry="11.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2 13 Q6 10 10 13 T18 13" stroke="currentColor" stroke-width="1.6" fill="none"/>'

export const easter: PackArt = {
  MarkObject: Egg,
  edge: null,
  backdrop: blossomsSpec as PackArt['backdrop'],
  symbolMask: svgMaskUrl('0 0 20 26', EGG_OUTLINE),
  symbolMotion: 'season-wobble',
  snowCap: false
}
