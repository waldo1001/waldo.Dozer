import { useMemo, useState } from 'react'
import type { SessionId, SessionSummary } from '../../../../../shared/contracts'
import { isChatPath } from '../../../../../shared/chat'
import { isCopilotAccount } from '../../../../../shared/provider'
import { accountOfSummary } from '../../../accounts/labels'
import { HandoverDialog } from '../../../handover/HandoverDialog'
import { api } from '../../../lib/api'
import { accountColor, accountIndex, STATE_COLOR } from '../colors'
import { duration } from '../format'
import { groupOf, orderGroups } from '../groups'
import type { LensProps } from '../lens'
import { LensTooltip } from '../Tooltip'
import { radius, toNeeds, type NeedsItem } from './radar'
import { useNeedsHistory } from './useNeedsHistory'
import './needs.css'

const CX = 300
const CY = 280
const RINGS = [5, 15, 30, 60]
const OUTER = radius(60)
const STEP = Math.PI / 180

const polar = (angleDeg: number, r: number): { x: number; y: number } => ({ x: CX + r * Math.cos(angleDeg * STEP), y: CY + r * Math.sin(angleDeg * STEP) })
const ageLabel = (ageMs: number): string => (ageMs > 3_600_000 ? '60m+' : duration(ageMs))
const stripIpc = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/** B6 (P25): the line above both halves. */
export function headline(items: readonly NeedsItem[]): string {
  const first = items[0]!
  return items.length === 1
    ? `1 session needs you: ${first.title}, waiting ${duration(first.ageMs)}.`
    : `${items.length} sessions need you. Oldest: ${first.title}, waiting ${duration(first.ageMs)}.`
}

/** Slice 171: the Needs me lens, a radar of the waits (distance = how long, sector = account) beside a queue with the action of each kind. */
export function NeedsLens(props: LensProps): React.JSX.Element {
  const { model, summaries, accounts, profiles, authByAccount, spaces, chatFolder, light, now, onOpen, onOpenSession } = props
  const changes = useNeedsHistory(now)
  const items = useMemo(() => toNeeds({ model, summaries, changes, now }), [model, summaries, changes, now])
  const [handover, setHandover] = useState<SessionSummary | null>(null)
  const [busy, setBusy] = useState<ReadonlySet<SessionId>>(new Set())
  const [errors, setErrors] = useState<Record<SessionId, string>>({})
  const [tip, setTip] = useState<{ x: number; y: number; item: NeedsItem } | null>(null)

  if (items.length === 0) {
    return (
      <div className="brain-needs-lens">
        <p className="brain-needs-empty">Nothing needs you.</p>
      </div>
    )
  }

  const colors = accountIndex(accounts)
  const mode = light ? 'light' : 'dark'
  const dotColor = (item: NeedsItem): string => STATE_COLOR[item.kind === 'Error' ? 'error' : 'waiting'][mode]
  const accountLabel = (item: NeedsItem): string => model.accounts.find((a) => a.id === item.accountId)?.label ?? 'Unknown account'
  const summaryOf = (id: SessionId): SessionSummary | undefined => summaries.find((s) => s.id === id)
  const groupLabel = (id: SessionId): string => {
    const s = summaryOf(id)
    if (!s) return 'Other spaces'
    return orderGroups(new Set([groupOf(s, spaces, chatFolder)]), spaces)[0]?.label ?? 'Other spaces'
  }

  const sectorAccounts = model.accounts.filter((a) => items.some((i) => i.accountId === a.id))
  const width = 360 / Math.max(1, sectorAccounts.length)
  const placed = sectorAccounts.flatMap((a, ai) => {
    const mine = items.filter((i) => i.accountId === a.id)
    const start = -90 + ai * width
    return mine.map((item, k) => ({ item, ...polar(start + ((k + 1) / (mine.length + 1)) * width, radius(item.ageMs / 60_000)) }))
  })

  const answer = (item: NeedsItem, kind: 'allow_once' | 'deny'): void => {
    if (item.requestId === null) return
    setBusy((b) => new Set(b).add(item.id))
    void api.sessions
      .answer(item.id, item.requestId, { kind })
      .catch((e: unknown) => setErrors((m) => ({ ...m, [item.id]: `Could not answer: ${stripIpc(e)}` })))
      .finally(() =>
        setBusy((b) => {
          const next = new Set(b)
          next.delete(item.id)
          return next
        })
      )
  }
  const clearError = (id: SessionId): void => setErrors((m) => (id in m ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)) : m))

  const handoverSummary = handover
  return (
    <div className="brain-needs-lens">
      <p className="brain-needs-headline">{headline(items)}</p>
      <div className="brain-needs-body">
        <div className="brain-needs-radar">
          <svg viewBox="0 0 620 560" role="img" aria-label="Radar of the sessions that need you" onMouseLeave={() => setTip(null)}>
            {sectorAccounts.map((a, ai) => {
              const color = accountColor(a.id, colors, light)
              const start = -90 + ai * width
              const from = polar(start, OUTER)
              const to = polar(start + width, OUTER)
              const mid = polar(start + width / 2, OUTER + 22)
              return (
                <g key={a.id}>
                  {sectorAccounts.length === 1 ? (
                    <circle cx={CX} cy={CY} r={OUTER} fill={color} fillOpacity={0.06} />
                  ) : (
                    <path d={`M ${CX} ${CY} L ${from.x} ${from.y} A ${OUTER} ${OUTER} 0 ${width > 180 ? 1 : 0} 1 ${to.x} ${to.y} Z`} fill={color} fillOpacity={0.06} />
                  )}
                  <line x1={CX} y1={CY} x2={from.x} y2={from.y} stroke={color} strokeOpacity={0.25} />
                  <text x={mid.x} y={mid.y} textAnchor="middle" dominantBaseline="middle" className="brain-needs-account" fill={color}>
                    {a.label}
                  </text>
                </g>
              )
            })}
            {RINGS.map((m) => (
              <g key={m}>
                <circle cx={CX} cy={CY} r={radius(m)} fill="none" stroke="currentColor" strokeOpacity={0.3} strokeDasharray="2 4" />
                <text x={CX + 4} y={CY - radius(m) - 3} className="brain-needs-ring">{`${m}m`}</text>
              </g>
            ))}
            <circle cx={CX} cy={CY} r={14} className="brain-needs-centre" />
            <text x={CX} y={CY} textAnchor="middle" dominantBaseline="middle" className="brain-needs-you">
              you
            </text>
            {placed.map(({ item, x, y }) => (
              <g
                key={item.id}
                className="brain-needs-dot"
                role="button"
                tabIndex={0}
                aria-label={`${item.title}, ${item.kind}, waiting ${duration(item.ageMs)}`}
                onClick={() => onOpen(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onOpen(item.id)
                  }
                }}
                onMouseMove={(e) => setTip({ x: e.clientX + 14, y: e.clientY + 14, item })}
                onMouseLeave={() => setTip(null)}
              >
                <circle cx={x} cy={y} r={8} fill="none" stroke={dotColor(item)} strokeWidth={1.5} className="brain-needs-pulse" />
                <circle cx={x} cy={y} r={8} fill={dotColor(item)} className="brain-needs-core" />
                <text x={x} y={y - 14} textAnchor="middle" className="brain-needs-label">{`${item.title} · ${ageLabel(item.ageMs)}`}</text>
              </g>
            ))}
          </svg>
          <div className="brain-needs-legend">
            <span>
              <i className="brain-needs-swatch" style={{ background: STATE_COLOR.waiting[mode] }} /> waiting / out of usage
            </span>
            <span>
              <i className="brain-needs-swatch" style={{ background: STATE_COLOR.error[mode] }} /> error
            </span>
            <span>
              <i className="brain-needs-swatch dashed" /> rings: minutes waiting (√ scale)
            </span>
          </div>
        </div>
        <div className="brain-needs-queue">
          {items.map((item) => {
            const color = dotColor(item)
            const s = summaryOf(item.id)
            const answering = busy.has(item.id)
            const error = errors[item.id]
            return (
              <article key={item.id} className="brain-needs-card" onClick={() => clearError(item.id)}>
                <div className="brain-needs-head">
                  <span className="brain-needs-badge" style={{ color, borderColor: color }}>
                    {item.kind}
                  </span>
                  <span className="brain-needs-title">{item.title}</span>
                  <span className="brain-needs-age">{duration(item.ageMs)}</span>
                </div>
                <div className="brain-needs-meta">
                  <span className="brain-needs-adot" style={{ background: accountColor(item.accountId, colors, light) }} />
                  {`${accountLabel(item)} · ${groupLabel(item.id)}`}
                </div>
                <div className="brain-needs-text">{item.text}</div>
                {error ? <div className="brain-needs-error">{error}</div> : null}
                <div className="brain-needs-actions">
                  {item.kind === 'Permission' ? (
                    <>
                      <button type="button" disabled={item.requestId === null || answering} onClick={() => answer(item, 'allow_once')}>
                        Allow
                      </button>
                      <button type="button" disabled={item.requestId === null || answering} onClick={() => answer(item, 'deny')}>
                        Deny
                      </button>
                    </>
                  ) : null}
                  {item.kind === 'Question' ? (
                    <button type="button" onClick={() => onOpen(item.id)}>
                      Answer
                    </button>
                  ) : null}
                  {item.kind === 'Out of usage' ? (
                    <button type="button" disabled={!s} onClick={() => s && setHandover(s)}>
                      Hand over…
                    </button>
                  ) : null}
                  {item.kind === 'Error' ? (
                    <button type="button" onClick={() => onOpen(item.id)}>
                      Open chat
                    </button>
                  ) : null}
                  <button type="button" onClick={() => onOpenSession(item.id)}>
                    Open session
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </div>
      {tip ? <LensTooltip x={tip.x} y={tip.y} lines={[tip.item.title, `${tip.item.kind} · ${accountLabel(tip.item)}`, tip.item.text]} /> : null}
      {handoverSummary ? (
        <HandoverDialog
          summary={handoverSummary}
          profiles={profiles}
          accounts={accounts}
          authByAccount={authByAccount}
          spacePin={spaces.find((sp) => sp.path === handoverSummary.projectPath)?.defaultProfileId ?? null}
          chat={isChatPath(handoverSummary.projectPath, chatFolder)}
          copilot={isCopilotAccount(accountOfSummary(handoverSummary, profiles, accounts))}
          onContinued={(next) => {
            setHandover(null)
            onOpenSession(next.id)
          }}
          onClose={() => setHandover(null)}
        />
      ) : null}
    </div>
  )
}
