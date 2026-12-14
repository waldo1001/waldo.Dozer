import type { BrainLens } from '../../../../shared/contracts'
import type { LensProps } from './lens'
import { MapLens } from './map/MapLens'
import { NeedsLens } from './needs/NeedsLens'
import { QuotaLens } from './quota/QuotaLens'
import { TimelineLens } from './timeline/TimelineLens'

/** Slice 169b B3.4: the body of a lens that is not drawn on the canvas, the tabpanel of its tab. `props` absent (static tests) = an empty body. */
export function LensBody({ lens, props }: { lens: BrainLens; props?: LensProps }): React.JSX.Element {
  return (
    <div id="brain-lens-body" role="tabpanel" aria-labelledby={`brain-tab-${lens}`} className="brain-lens-body">
      {props && lens === 'timeline' ? <TimelineLens {...props} /> : null}
      {props && lens === 'needs' ? <NeedsLens {...props} /> : null}
      {props && lens === 'quota' ? <QuotaLens {...props} /> : null}
      {props && lens === 'map' ? <MapLens {...props} /> : null}
    </div>
  )
}
