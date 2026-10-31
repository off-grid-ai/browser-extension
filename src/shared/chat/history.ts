import type { ChatLibrary, StoredChat } from './library'

export interface HistoryParams {
  readonly query?: string
  readonly limit?: number
  readonly cursor?: string
}
export interface HistoryRow {
  readonly id: string
  readonly title: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly origin?: string
  readonly snippet?: string
}
export interface HistoryPage {
  readonly conversations: HistoryRow[]
  readonly nextCursor?: string
}
export const HISTORY_DELAY = 250
export const HISTORY_LIMIT = 30
export const SEARCH_OFFLINE =
  'Search needs Off Grid AI Desktop. Showing chats saved in this browser.'

export function historyParams(query: string, cursor?: string): HistoryParams {
  const clean = query.trim()
  return { limit: HISTORY_LIMIT, ...(clean ? { query: clean } : {}), ...(cursor ? { cursor } : {}) }
}

/** Validate the message boundary without importing any browser API. */
export function parseHistoryParams(raw: Record<string, unknown>): HistoryParams | null {
  const { query, limit, cursor } = raw
  if (
    query !== undefined &&
    (typeof query !== 'string' || !query.trim() || query.trim().length > 500)
  ) {
    return null
  }
  if (limit !== undefined && !validLimit(limit, query === undefined ? 100 : 50)) {
    return null
  }
  if (cursor !== undefined && typeof cursor !== 'string') {
    return null
  }
  return {
    ...(query === undefined ? {} : { query: (query as string).trim() }),
    ...(limit === undefined ? {} : { limit: limit as number }),
    ...(cursor === undefined ? {} : { cursor: cursor as string })
  }
}

export function shapeHistoryPage(raw: unknown): HistoryPage {
  const page = raw as HistoryPage | null
  const rows = Array.isArray(raw) ? raw : page?.conversations
  if (!Array.isArray(rows)) {
    throw new Error('Invalid history page')
  }
  return {
    conversations: rows,
    ...(typeof page?.nextCursor === 'string' && page.nextCursor
      ? { nextCursor: page.nextCursor }
      : {})
  }
}

export type HistoryRequest = (params: HistoryParams) => Promise<HistoryPage | null>
export interface HistoryState {
  readonly query: string
  readonly page: HistoryPage | null
  readonly loading: boolean
  readonly offline: boolean
}

/** Owns debounce, stale reply rejection, cursor use and append state. */
export function createHistory(request: HistoryRequest, publish: (state: HistoryState) => void) {
  let state: HistoryState = { query: '', page: null, loading: false, offline: false }
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  async function fetchPage(append: boolean) {
    const version = ++generation
    state = { ...state, loading: true }
    publish(state)
    let page: HistoryPage | null
    try {
      page = await request(historyParams(state.query, append ? state.page?.nextCursor : undefined))
    } catch {
      page = null
    }
    if (version !== generation) {
      return
    }
    const conversations = append
      ? [...(state.page?.conversations ?? []), ...(page?.conversations ?? [])]
      : page?.conversations
    state = {
      ...state,
      loading: false,
      offline: page === null,
      page:
        page && conversations
          ? {
              ...page,
              conversations: [...new Map(conversations.map((row) => [row.id, row])).values()]
            }
          : null
    }
    publish(state)
  }
  return {
    query(value: string) {
      clearTimeout(timer)
      generation++
      state = { query: value.trim(), page: null, loading: true, offline: false }
      publish(state)
      timer = setTimeout(
        () => {
          void fetchPage(false)
        },
        state.query ? HISTORY_DELAY : 0
      )
    },
    more() {
      if (!state.loading && state.page?.nextCursor) {
        void fetchPage(true)
      }
    },
    dispose() {
      clearTimeout(timer)
      generation++
    }
  }
}

/** Reuse the existing session open path with a Desktop transcript absent from the cache. */
export async function findHistoryConversation(
  request: (params: HistoryParams) => Promise<unknown>,
  id: string
): Promise<StoredChat | null> {
  let cursor: string | undefined
  do {
    const page = shapeHistoryPage(await request({ limit: 100, ...(cursor ? { cursor } : {}) }))
    const row = page.conversations.find((c) => c.id === id) as StoredChat | undefined
    if (row) {
      return row
    }
    if (page.nextCursor === cursor) {
      return null
    }
    cursor = page.nextCursor
  } while (cursor)
  return null
}

function validLimit(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max
}

export function openSavedChat(
  source: { library: ChatLibrary; id: string },
  request: () => Promise<StoredChat | null>,
  open: (row: StoredChat) => void
) {
  const cached = source.library.chats.find((row) => row.id === source.id)
  if (cached) {
    open(cached)
    return
  }
  void request()
    .then((row) => {
      if (row) {
        open(row)
      }
    })
    .catch(() => undefined)
}

/**
 * Whether the drawer has something to show. Cached chats show at once while the desktop's
 * first page is asked for; only with no cache, or a search whose results are not in yet, does
 * the drawer wait on the desktop.
 */
export function historyLoaded(state: HistoryState, cached: number): boolean {
  return !(state.loading && !state.page && (state.query !== '' || cached === 0))
}
