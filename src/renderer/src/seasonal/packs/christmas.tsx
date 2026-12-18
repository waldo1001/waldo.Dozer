import { snowSpec, svgMaskUrl } from '../canvas'
import type { PackArt } from './index'

/** Slice 165a B4, moved by slice 195: the Santa hat of the mockup on the teal upright of the 22 px mark, like the Sinterklaas mitre, so the orange and blue curves stay visible. */
function SantaHat(): React.JSX.Element {
  return (
    <svg className="season-deco" style={{ left: 1, top: -6, width: 9, height: 8, transform: 'rotate(-12deg)' }} viewBox="0 0 40 36">
      <path d="M4 28 C10 10 22 2 32 6 C28 12 30 20 34 28 Z" fill="#b8323a" />
      <rect x="1" y="26" width="36" height="8" rx="4" fill="#f4f1ea" />
      <circle cx="33" cy="6" r="4.5" fill="#f4f1ea" />
    </svg>
  )
}

/** The snowflake of the mockup: three crossed lines with a small chevron at each end. */
const SNOWFLAKE = [0, 60, 120].map((a) => `<g transform="rotate(${a})"><path d="M0 -10 V10"/><path d="M-3 -7 L0 -4 L3 -7 M-3 7 L0 4 L3 7"/></g>`).join('')

export const christmas: PackArt = {
  MarkObject: SantaHat,
  edge: { kind: 'lights', colors: ['#f3e6c4', '#3f8f8b', '#4f7cac', '#d97757'] },
  backdrop: snowSpec as PackArt['backdrop'],
  symbolMask: svgMaskUrl('-12 -12 24 24', `<g stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none">${SNOWFLAKE}</g>`),
  symbolMotion: 'season-spin',
  snowCap: true
}
