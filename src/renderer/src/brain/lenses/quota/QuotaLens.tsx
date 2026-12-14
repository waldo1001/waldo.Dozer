import { useState } from 'react'
import type { AccountId } from '../../../../../shared/contracts'
import { accountColor, accountIndex, STATE_COLOR } from '../colors'
import { clock, shortTokens } from '../format'
import type { LensProps } from '../lens'
import { LensTooltip } from '../Tooltip'
import { quotaHeadline, toQuota, type QuotaCard, type QuotaPoint } from './quota'
import { useSamples } from './useSamples'
import './quota.css'

const W = 360
const H = 150
const PAD = { left: 38, right: 10, top: 10, bottom: 22 }

interface Tip {
  x: number
  y: number
  lines: string[]
}

const round = (n: number): number => Math.round(n)

/** The SVG chart of one card: the samples as a solid line, the projection dashed, the reset dotted. */
function Chart({ card, color, light, now, onTip }: { card: QuotaCard; color: string; light: boolean; now: number; onTip(tip: Tip | null): void }): React.JSX.Element {
  const span = Math.max(1, card.end - card.start)
  const x = (t: number): number => PAD.left + Math.max(0, Math.min(1, (t - card.start) / span)) * (W - PAD.left - PAD.right)
  const y = (p: number): number => H - PAD.bottom - (Math.max(0, Math.min(100, p)) / 100) * (H - PAD.top - PAD.bottom)
  const line = card.points.map((p) => `${x(p.at).toFixed(1)},${y(p.percent).toFixed(1)}`).join(' ')
  const warn = STATE_COLOR.waiting[light ? 'light' : 'dark']
  const hover = (p: QuotaPoint) => (e: React.MouseEvent): void => onTip({ x: e.clientX + 12, y: e.clientY + 12, lines: [clock(p.at), `${round(p.percent)}% of ${card.windowLabel}`] })
  return (
    <svg className="brain-quota-chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${card.title}: ${round(card.percent)}% of ${card.windowLabel}`}>
      {[0, 50, 100].map((p) => (
        <g key={p}>
          <line className="brain-quota-grid" x1={PAD.left} x2={W - PAD.right} y1={y(p)} y2={y(p)} />
          <text className="brain-quota-axis" x={PAD.left - 6} y={y(p) + 3} textAnchor="end">{`${p}%`}</text>
        </g>
      ))}
      {card.resetsAt !== null ? <line className="brain-quota-reset" x1={x(card.resetsAt)} x2={x(card.resetsAt)} y1={PAD.top} y2={H - PAD.bottom} strokeDasharray="1 3" /> : null}
      {card.projection ? (
        <line className="brain-quota-projection" x1={x(card.projection.from.at)} y1={y(card.projection.from.percent)} x2={x(card.projection.to.at)} y2={y(card.projection.to.percent)} stroke={color} strokeWidth={2} strokeDasharray="4 4" strokeOpacity={0.7} />
      ) : null}
      {card.warn && card.hitAt !== null ? <circle className="brain-quota-hit" cx={x(card.hitAt)} cy={y(100)} r={4} fill="none" stroke={warn} strokeWidth={2} /> : null}
      <polyline className="brain-quota-line" points={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {card.points.map((p, i) => (
        <g key={i}>
          {i === card.points.length - 1 ? <circle className="brain-quota-dot" cx={x(p.at)} cy={y(p.percent)} r={4} fill={color} /> : <circle className="brain-quota-dot" cx={x(p.at)} cy={y(p.percent)} r={2.5} fill={color} />}
          <circle className="brain-quota-hover" cx={x(p.at)} cy={y(p.percent)} r={8} fill="transparent" onMouseEnter={hover(p)} onMouseMove={hover(p)} onMouseLeave={() => onTip(null)} />
        </g>
      ))}
      <text className="brain-quota-axis" x={PAD.left} y={H - 6} textAnchor="start">
        {clock(card.start)}
      </text>
      <text className="brain-quota-axis" x={x(Math.min(now, card.end))} y={H - 6} textAnchor="middle">
        now
      </text>
      {card.resetsAt !== null ? (
        <text className="brain-quota-axis" x={W - PAD.right} y={H - 6} textAnchor="end">{`reset ${clock(card.resetsAt)}`}</text>
      ) : null}
    </svg>
  )
}

function Card({ card, color, light, now, onOpen, onTip }: { card: QuotaCard; color: string; light: boolean; now: number; onOpen(id: string): void; onTip(tip: Tip | null): void }): React.JSX.Element {
  const biggest = Math.max(0, ...card.sessions.map((s) => s.tokens ?? 0))
  return (
    <section className="brain-quota-card" data-account={card.accountId}>
      <h3 className="brain-quota-title">
        <span className="brain-quota-swatch" style={{ background: color }} />
        <span className="brain-quota-name">{card.title}</span>
      </h3>
      <div className="brain-quota-figure">
        <span className="brain-quota-big">{`${round(card.percent)}%`}</span>
        <span className="brain-quota-of">{`of ${card.windowLabel}${card.second ? ` · ${card.second.label} ${round(card.second.percent)}%` : ''}`}</span>
      </div>
      <div className={card.warn ? 'brain-quota-status brain-quota-warn' : 'brain-quota-status'} style={card.warn ? { color: STATE_COLOR.waiting[light ? 'light' : 'dark'] } : undefined}>
        {card.status}
      </div>
      <Chart card={card} color={color} light={light} now={now} onTip={onTip} />
      <div className="brain-quota-sessions-head">Sessions by tokens (bright = working)</div>
      {card.sessions.map((s) => (
        <button key={s.id} type="button" className="brain-quota-row" onClick={() => onOpen(s.id)}>
          <span className="brain-quota-row-name">{s.title}</span>
          <span className="brain-quota-bar-track">
            <span className="brain-quota-bar" style={{ width: `${biggest > 0 ? ((s.tokens ?? 0) / biggest) * 100 : 0}%`, background: color, opacity: s.working ? 1 : 0.55 }} />
          </span>
          <span className="brain-quota-row-value">{shortTokens(s.tokens)}</span>
        </button>
      ))}
    </section>
  )
}

/** Slice 172: the Quota lens, one card per account with the fill of its first usage window, its projection and its heaviest sessions. */
export function QuotaLens(props: LensProps): React.JSX.Element {
  const { accounts, model, now, light, onOpen } = props
  const ids: AccountId[] = accounts.filter((a) => a.deletedAt === null).map((a) => a.id)
  const samples = useSamples(ids)
  const [tip, setTip] = useState<Tip | null>(null)
  const cards = toQuota({ accounts, model, samples, now })
  const index = accountIndex(accounts)
  if (cards.length === 0) {
    return (
      <div className="brain-quota">
        <p className="brain-quota-empty">No usage figures yet. They arrive when a session of the account starts or finishes a turn.</p>
      </div>
    )
  }
  return (
    <div className="brain-quota">
      <div className="brain-quota-headline">
        {quotaHeadline(cards)
          .split('\n')
          .map((line) => (
            <div key={line}>{line}</div>
          ))}
      </div>
      <div className="brain-quota-grid-cards">
        {cards.map((card) => (
          <Card key={card.accountId} card={card} color={accountColor(card.accountId, index, light)} light={light} now={now} onOpen={onOpen} onTip={setTip} />
        ))}
      </div>
      {tip ? <LensTooltip x={tip.x} y={tip.y} lines={tip.lines} /> : null}
    </div>
  )
}
