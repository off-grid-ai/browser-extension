import { parseHistoryParams, type HistoryParams } from '../../../src/shared/chat/history'
import type { DesktopConversation } from '../../../src/shared/desktop/link'

/** Synthetic Desktop pages. Cursors preserve timestamp ties and bind to the query. */
export function conversationPage(rows: readonly DesktopConversation[], params: HistoryParams) {
  const valid = parseHistoryParams({ ...params })
  if (!valid || Object.keys(params).some((k) => !['query', 'limit', 'cursor'].includes(k)))
    throw new Error('invalid')
  const query = valid.query ?? null
  const limit = valid.limit ?? (query === null ? 100 : 30)
  let sorted = [...rows].sort(
    (a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  )
  if (query !== null)
    sorted = sorted.filter((c) =>
      [c.title, ...c.turns.map((t) => t.content)].some((text) =>
        text.toLowerCase().includes(query.toLowerCase())
      )
    )
  if (valid.cursor !== undefined) {
    const cursor = JSON.parse(Buffer.from(valid.cursor, 'base64url').toString()) as {
      query: string | null
      id: string
      updatedAt: number
    }
    if (
      cursor.query !== query ||
      typeof cursor.id !== 'string' ||
      typeof cursor.updatedAt !== 'number'
    )
      throw new Error('invalid')
    sorted = sorted.filter(
      (c) =>
        c.updatedAt < cursor.updatedAt || (c.updatedAt === cursor.updatedAt && c.id < cursor.id)
    )
  }
  const page = sorted.slice(0, limit)
  const last = page.at(-1)
  return {
    conversations:
      query === null
        ? page
        : page.map(({ turns, ...row }) => ({
            ...row,
            snippet: (
              turns.find((t) => t.content.toLowerCase().includes(query.toLowerCase()))?.content ??
              row.title
            ).slice(0, 200),
            turnCount: turns.length
          })),
    ...(sorted.length > limit && last
      ? {
          nextCursor: Buffer.from(
            JSON.stringify({ query, id: last.id, updatedAt: last.updatedAt })
          ).toString('base64url')
        }
      : {})
  }
}
