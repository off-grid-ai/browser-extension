// Origin decisions and an injectable fill/save sequence. No browser APIs or credentials kept.
import type { FillResult } from '../messaging/contracts'
import { fillRefusalText } from '../vault/copy'
import { originForRequest } from './origin'

export const PAGE_CHANGED = 'The page changed before the password was filled. Try again.'
export const pageChanged = (): FillResult => ({ ok: false, reason: PAGE_CHANGED })

export interface FillTarget {
  readonly tabId: number
  readonly origin: string
}

export interface FillReply {
  readonly ok: boolean
  readonly filled?: number
  readonly reason?: string
  readonly origin?: string
  readonly username?: string
}

export function originUnchanged(url: string | undefined, expected: string): boolean {
  return originForRequest(url ?? '') === expected
}

/** Only a successful, nonempty fill on the prepared origin can become a saved login. */
export function confirmedSaveOrigin(reply: FillReply, expected: string): string | null {
  return reply.ok && (reply.filled ?? 0) > 0 && reply.origin === expected ? reply.origin : null
}

interface FillPorts {
  readonly prepare?: (tabId: number) => Promise<unknown>
  readonly readUrl: (tabId: number) => Promise<string | undefined>
  readonly send: (target: FillTarget) => Promise<FillReply>
  readonly save?: (reply: FillReply & { origin: string }) => Promise<FillResult>
}

/** Re-read the browser record at each boundary. The content gate covers navigation in flight. */
export async function boundFill(target: FillTarget, ports: FillPorts): Promise<FillResult> {
  try {
    return await runFill(target, ports)
  } catch (error) {
    const current = await ports.readUrl(target.tabId).catch(() => undefined)
    return originUnchanged(current, target.origin)
      ? { ok: false, reason: error instanceof Error ? error.message : 'Not filled.' }
      : pageChanged()
  }
}

async function runFill(target: FillTarget, ports: FillPorts): Promise<FillResult> {
  await ports.prepare?.(target.tabId)
  const url = await ports.readUrl(target.tabId).catch(() => undefined)
  if (!originUnchanged(url, target.origin)) {
    return pageChanged()
  }
  const reply = await ports.send(target)
  if (!reply.ok) {
    return reply.reason === 'wrong_site'
      ? pageChanged()
      : { ok: false, reason: fillRefusalText(reply.reason) }
  }
  if (ports.save) {
    const origin = confirmedSaveOrigin(reply, target.origin)
    const current = await ports.readUrl(target.tabId).catch(() => undefined)
    if (!origin || !originUnchanged(current, origin)) {
      return pageChanged()
    }
    return ports.save({ ...reply, origin })
  }
  return { ok: true, filled: reply.filled ?? 0 }
}
