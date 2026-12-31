import type { z } from 'zod'
import type { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS } from '../../../shared/browser'
import type { SessionId } from '../../../shared/contracts'
import type { BrowserPages, Page } from '../pages'

/** Slice 112 (B4), cut up in slice 138 (B1): the twelve tools, as functions of one session's page. No tool throws: every failure is an `isError` result. */

export interface BrowserResult {
  text: string
  isError?: boolean
  /** Base64 of a PNG: the screenshot's picture, sent before the text. */
  image?: string
}

export type BrowserHandlers = Record<(typeof BROWSER_READ_TOOLS)[number] | (typeof BROWSER_ACTION_TOOLS)[number], (input: unknown) => Promise<BrowserResult>>

export interface ToolContext {
  pages: BrowserPages
  sessionId: SessionId
}

/** One tool of the browser server: its name and texts as the model sees them. */
interface ToolBase {
  /** The name the model sees, e.g. 'read_page'. */
  name: string
  kind: 'read' | 'action'
  description: string
  schema: z.ZodRawShape
}

/** A tool that works on one tab, Claude's. */
export interface PageTool extends ToolBase {
  /** false: the tool skips the queue and the re-zoom (decision 1297). */
  queued?: false
  /** true: the call is wrapped in `withEffects` (slice 142). */
  effects?: true
  handle(page: Page, input: Record<string, unknown>, ctx: ToolContext): Promise<BrowserResult>
}

/** 254c (C3.2): a tool that works on the session's browser and not on one tab: no `ensure`, no turn of the jar, no effects. */
export interface SessionTool extends ToolBase {
  session(input: Record<string, unknown>, ctx: ToolContext): Promise<BrowserResult>
  /** Never set; they keep `queued` and `effects` readable on a `BrowserTool`. */
  queued?: never
  effects?: never
}

export type BrowserTool = PageTool | SessionTool

export const TEXT_CUT = 20_000

export const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))
export const fail = (text: string): BrowserResult => ({ text, isError: true })
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
export const cut = (text: string): string => (text.length > TEXT_CUT ? `${text.slice(0, TEXT_CUT)}\n(cut at 20,000 characters)` : text)
