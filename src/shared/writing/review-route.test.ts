import { describe, expect, it } from 'vitest'
import { PANEL_ROUTE_TTL_MS, readPanelRoute } from '../inline/panel-route'
import { MAX_WRITING_CHARS } from './contracts'
import { writingRouteFor } from './review-route'

describe('the writing review route', () => {
  it('carries the text and the field to write fixes back into', () => {
    const route = writingRouteFor('Hi there.', 100, { target: { tabId: 4, frameId: 2 } })
    expect(readPanelRoute(route, 150)).toEqual(route)
  })

  it('from a selection has no field: the panel copies instead', () => {
    expect(readPanelRoute(writingRouteFor('Docs text', 1), 1)).toEqual({
      view: 'writing',
      text: 'Docs text',
      at: 1
    })
  })

  it('caps the text and drops a bad target, a stale note or an empty one', () => {
    expect(writingRouteFor('x'.repeat(MAX_WRITING_CHARS + 5), 1).text).toHaveLength(
      MAX_WRITING_CHARS
    )
    expect(
      readPanelRoute({ view: 'writing', text: 'a', at: 1, target: { tabId: 'x', frameId: 0 } }, 1)
    ).toEqual({ view: 'writing', text: 'a', at: 1 })
    expect(readPanelRoute(writingRouteFor('a', 1), 2 + PANEL_ROUTE_TTL_MS)).toBeNull()
    expect(readPanelRoute({ view: 'writing', text: '', at: 1 }, 1)).toBeNull()
    expect(readPanelRoute({ view: 'writing', text: 'a', at: 5 }, 1)).toBeNull()
  })
})

describe('the review route for a rich box', () => {
  it('carries the field as Markdown, so the panel shows it formatted', () => {
    const route = writingRouteFor('Plan:\nScope: fix', 1, {
      target: { tabId: 1, frameId: 0 },
      markdown: 'Plan:\n- *Scope:* fix'
    })
    expect(readPanelRoute(route, 1)).toEqual(route)
    expect(readPanelRoute({ ...route, markdown: 7 }, 1)).toEqual({
      view: 'writing',
      text: 'Plan:\nScope: fix',
      target: { tabId: 1, frameId: 0 },
      at: 1
    })
  })
})
