// Inline generation policy. URLs come only from the browser's sender record.
import { isSameSite, originForRequest } from '../autofill/origin'
import type { DesktopLink } from '../desktop/link'
import { newRequestId } from '../vault/correlator'
import { parseSuggestPrefs, suggestOptions } from './suggest'
import { SUGGEST_COPY } from './view-model'
import type { InlineGeneration } from './contracts'

/** Read saved choices in the worker, then ask Desktop through the sealed vault link. */
export async function generateInline(
  frame: { readonly url: string; readonly topUrl: string },
  deps: Pick<DesktopLink, 'vault'> & { savedOptions(): Promise<unknown> }
): Promise<InlineGeneration> {
  if (!originForRequest(frame.url) || !isSameSite(frame.url, frame.topUrl)) {
    return { note: SUGGEST_COPY.crossSite }
  }
  try {
    const prefs = parseSuggestPrefs(await deps.savedOptions())
    const response = await deps.vault({
      id: newRequestId(),
      type: 'generatePassword',
      spec: { mode: 'random', ...suggestOptions(prefs) }
    })
    return response.type === 'password' && response.password
      ? { password: response.password }
      : { note: SUGGEST_COPY.unavailable }
  } catch {
    return { note: SUGGEST_COPY.unavailable }
  }
}
