import { formatBytes } from '../../../shared/browser'
import type { PendingDownload } from '../../../shared/contracts'

/** B7.7: the question of the oldest waiting download, as a bar of the browser (not a chat card: a card can be answered only while its session runs). */
export function DownloadBar({ download, onAnswer }: { download: PendingDownload; onAnswer: (answer: 'save' | 'refuse') => void }): React.JSX.Element {
  return (
    <div className="browser-downloads" role="group" aria-label="Download">
      <span className="browser-download-text">{`${download.name} from ${download.site}, ${formatBytes(download.bytes)}`}</span>
      <button className="button small primary" onClick={() => onAnswer('save')}>
        Save
      </button>
      <button className="button small" onClick={() => onAnswer('refuse')}>
        Refuse
      </button>
    </div>
  )
}
