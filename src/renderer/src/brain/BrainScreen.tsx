import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { BrainLens, SessionId } from '../../../shared/contracts'
import { currentPalette, onThemeChange } from '../theme/runtime'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { BrainPanel } from './BrainPanel'
import { BrainChat } from './BrainChat'
import { chooseView } from './actions'
import { doneTracker } from './doneStore'
import { LensBody } from './lenses/LensBody'
import { LensTabs } from './lenses/LensTabs'
import { initialGroup, initialLens, isTypingTarget, lensForKey, readyLenses, tabChange, type LensProps } from './lenses/lens'
import { sparkKey, toBrainModel, type BrainModelInput, type BrainNeuron } from './model'
import { brainUiReducer, initialBrainUi, type BrainUi } from './uiState'
import { useBrainData } from './useBrainData'
import './brain.css'

export interface BrainScreenHandlers {
  onClose(): void
  onToggleNeeds(): void
  onChooseView(is3d: boolean): void
  onOpenSession(id: SessionId): void
}

export interface BrainScreenViewProps {
  model: BrainModelInput
  ui: BrainUi
  handlers: BrainScreenHandlers
  /** `sparkKey`s whose wait is active. */
  waiting: ReadonlySet<string>
  /** Slice 105b: the chat inside the open panel; absent (static tests) = an empty area. */
  renderChat?: (n: BrainNeuron) => React.ReactNode
  /** Slice 169b: the chosen lens, the tabs' choice handler and the ready lenses (default `readyLenses()`). */
  lens?: BrainLens
  onChooseLens?(lens: BrainLens): void
  ready?: readonly BrainLens[]
  /** What a lens receives; absent (static tests) = an empty body. */
  lensProps?: LensProps
  /** The summary's account count when it is not `model.accounts.length`. */
  accountCount?: number
  /** Slice 176 B5: receives the header's slot for a tab's own controls (`LensProps.toolsEl`). */
  toolsRef?: React.Ref<HTMLDivElement>
}

/** Slice 176 B5: the tabs that show the "Needs me only" button; the others have a list of their own. */
const NEEDS_ONLY_LENSES: readonly BrainLens[] = ['lines', 'planets', 'accounts', 'spaces']

function BrainIcon(): React.JSX.Element {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="5" cy="6" r="2.2" />
      <circle cx="15" cy="5" r="1.6" />
      <circle cx="11" cy="15" r="2.6" />
      <path d="M6.6 7.6 9.6 12.8M14.4 6.5 12 12.6M7.2 5.8 13.4 5.1" />
    </svg>
  )
}

/** Slice 105b B5.6 (P5): Escape closes the panel unless something handled it or the focus is in a text field. */
export function escapeCloses(event: { defaultPrevented: boolean }, active: Element | null): boolean {
  if (event.defaultPrevented) return false
  if (!active) return true
  const tag = active.tagName.toLowerCase()
  if (tag === 'textarea' || tag === 'input') return false
  return !active.closest('[contenteditable]')
}

/** B5, B7: the screen without state or effects; `BrainScreen` feeds it. Every tab is a lens body (slice 178 removed the canvas). */
export function BrainScreenView({ model, ui, handlers, waiting, renderChat, lens = 'planets', onChooseLens, ready, lensProps, accountCount, toolsRef }: BrainScreenViewProps): React.JSX.Element {
  const open = ui.openId !== null ? model.neurons.find((n) => n.id === ui.openId) : undefined
  return (
    <section className="brain" aria-label="Agents">
      <header className="brain-top">
        <BrainIcon />
        <h1>Agents</h1>
        <span className="brain-muted">{`${model.neurons.length} agents · ${accountCount ?? model.accounts.length} accounts`}</span>
        <LensTabs lenses={ready ?? readyLenses()} lens={lens} onChoose={onChooseLens ?? (() => undefined)} />
        <div className="brain-grow" />
        <div className="brain-tools" ref={toolsRef} />
        {NEEDS_ONLY_LENSES.includes(lens) ? (
          <button type="button" className={`brain-needs${ui.needsOnly ? ' on' : ''}`} aria-pressed={ui.needsOnly} onClick={handlers.onToggleNeeds}>
            <span className="brain-needs-dot" />
            <span>Needs me only</span>
            <span className="brain-needs-count">{model.needsCount}</span>
          </button>
        ) : null}
      </header>
      <div className="brain-lens-area">
        <LensBody lens={lens} props={lensProps} />
        {open ? <BrainPanel neuron={open} model={model} waiting={waiting} chat={renderChat?.(open)} handlers={handlers} /> : null}
      </div>
    </section>
  )
}

/** Slice 97b: the Agent Brain screen (route `{ kind: 'brain' }`). */
export function BrainScreen(): React.JSX.Element {
  const { summaries, accounts, profiles, authByAccount, selectSession, spaces, chatFolder } = useOverview()
  const data = useBrainData(accounts)
  const [ui, dispatch] = useReducer(brainUiReducer, initialBrainUi)
  const [now, setNow] = useState(() => Date.now())
  const [palette, setPalette] = useState(currentPalette)
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(() => new Set())
  const [is3d, setIs3d] = useState(false)
  const is3dTouched = useRef(false)
  // Slice 169b B3: the chosen lens; the remembered one arrives once, a click or key before that wins.
  const [lens, setLens] = useState<BrainLens>('planets')
  const lensTouched = useRef(false)
  // Slice 176 B5: the header's slot for a tab's own controls, and how the Planets group (remembered, once).
  const [toolsEl, setToolsEl] = useState<HTMLElement | null>(null)
  const [planetsGroup, setPlanetsGroup] = useState<'account' | 'space'>('account')
  const groupSet = useRef(false)

  useEffect(() => onThemeChange(setPalette), [])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  // The remembered choice arrives once; a click before that wins.
  useEffect(() => {
    if (data.brain3d !== null && !is3dTouched.current) setIs3d(data.brain3d)
  }, [data.brain3d])
  useEffect(() => {
    if (data.brainLens !== null && !lensTouched.current) setLens(initialLens({ agentsTab: data.agentsTab, brainLens: data.brainLens }, readyLenses()))
  }, [data.brainLens, data.agentsTab])
  useEffect(() => {
    if (data.brainLens === null || groupSet.current) return
    groupSet.current = true
    setPlanetsGroup(initialGroup({ planetsGroup: data.planetsGroup, agentsTab: data.agentsTab, brainLens: data.brainLens }))
  }, [data.brainLens, data.agentsTab, data.planetsGroup])

  const model = useMemo(
    () => toBrainModel({ summaries, accounts, profiles, authByAccount, usage: data.usage, snapshot: data.snapshot, doneSeenAt: doneTracker.seen(), now }),
    [summaries, accounts, profiles, authByAccount, data.usage, data.snapshot, now]
  )
  const light = palette.scheme === 'light'
  const uiNow: BrainUi = { ...ui, is3d }

  // Waits (decision 1129) in state for the lenses; the reads (one spark each) are the Planets' own subscription.
  useEffect(
    () =>
      api.on('brain:spark', (spark) => {
        if (spark.kind === 'read') return
        const key = sparkKey(spark.readerId, spark.targetId)
        setWaiting((current) => {
          const next = new Set(current)
          if (spark.kind === 'wait-start') next.add(key)
          else next.delete(key)
          return next
        })
      }),
    []
  )

  // Slice 169b B3.2, slice 176 B5: choose a lens at once, remember it (`tabChange` says where); a rejection is ignored (the tab stays).
  const chooseLens = useCallback((next: BrainLens): void => {
    lensTouched.current = true
    setLens(next)
    void api.settings.update(tabChange(next, readyLenses())).catch(() => undefined)
  }, [])
  // Slice 178 B7 (P10): the grouping of the Planets is written at once; the remembered one never overrides it afterwards.
  const chooseGroup = useCallback((next: 'account' | 'space'): void => {
    groupSet.current = true
    setPlanetsGroup(next)
    void api.settings.update({ planetsGroup: next }).catch(() => undefined)
  }, [])
  // B3.3 (P10, P5): the digit keys switch to the n-th visible tab unless something handled the key or the focus is in a text field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTypingTarget(document.activeElement)) return
      const next = lensForKey(event, readyLenses())
      if (next === null) return
      event.preventDefault()
      chooseLens(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chooseLens])

  // Escape closes the panel (B7.1).
  useEffect(() => {
    if (ui.openId === null) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && escapeCloses(event, document.activeElement)) dispatch({ type: 'close' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.openId])
  // A planet that left while its panel was up closes it.
  useEffect(() => {
    if (ui.openId !== null && !model.neurons.some((n) => n.id === ui.openId)) dispatch({ type: 'close' })
  }, [model, ui.openId])

  const handlers = useMemo<BrainScreenHandlers>(
    () => ({
      onClose: () => dispatch({ type: 'close' }),
      onToggleNeeds: () => dispatch({ type: 'toggleNeeds' }),
      onChooseView: (next) => {
        is3dTouched.current = true
        setIs3d(next)
        void chooseView(api, next).catch(() => setIs3d(!next))
      },
      onOpenSession: (id) => selectSession(id)
    }),
    [selectSession]
  )
  // Slice 105b B5.2: the open agent's chat; keyed by session so switching remounts it (draft, focus, error line).
  const renderChat = useCallback(
    (n: BrainNeuron): React.ReactNode => <BrainChat key={n.id} sessionId={n.id} title={n.title} codex={n.runtime === 'codex'} unread={n.unread} />,
    []
  )

  const chatOpen = ui.openId !== null
  const lensProps = useMemo<LensProps>(
    () => ({
      model, summaries, accounts, profiles, authByAccount, spaces, chatFolder, light, palette, needsOnly: ui.needsOnly, toolsEl, planetsGroup, onChooseGroup: chooseGroup, is3d, onChooseView: handlers.onChooseView, chatOpen, waiting, now,
      onOpen: (id) => dispatch({ type: 'open', id }),
      onOpenSession: (id) => selectSession(id)
    }),
    [model, summaries, accounts, profiles, authByAccount, spaces, chatFolder, light, palette, ui.needsOnly, toolsEl, planetsGroup, chooseGroup, is3d, handlers.onChooseView, chatOpen, waiting, now, selectSession]
  )

  return (
    <BrainScreenView
      model={model}
      ui={uiNow}
      handlers={handlers}
      waiting={waiting}
      renderChat={renderChat}
      lens={lens}
      onChooseLens={chooseLens}
      lensProps={lensProps}
      toolsRef={setToolsEl}
    />
  )
}
