import { describe, expect, it } from 'vitest'
import { PANEL_ROUTE_TTL_MS, readPanelRoute } from '../inline/panel-route'
import { MAX_WRITING_CHARS } from './contracts'
import { rewriteRouteFor, writingRouteFor } from './review-route'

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

describe('the route from "Rewrite with Off Grid AI"', () => {
  it('carries the selection, its span in the field, and rewrites at once', () => {
    const route = writingRouteFor('Build: We ship.', 1, {
      target: { tabId: 3, frameId: 0 },
      markdown: '- *Build:* We ship.',
      span: { start: 40, end: 55 },
      rewrite: true
    })
    expect(readPanelRoute(route, 1)).toEqual(route)
  })

  it('drops a span with no field, or a bad span, and anything but a true rewrite', () => {
    expect(writingRouteFor('a', 1, { span: { start: 0, end: 1 } }).span).toBeUndefined()
    const route = { view: 'writing', text: 'a', at: 1, target: { tabId: 1, frameId: 0 } }
    expect(readPanelRoute({ ...route, span: { start: 5, end: 5 }, rewrite: 'yes' }, 1)).toEqual(
      route
    )
    expect(readPanelRoute({ ...route, span: 'x' }, 1)).toEqual(route)
  })
})

describe('rewriteRouteFor', () => {
  const at = { tabId: 9, frameId: 2 }

  it("takes the box's formatted selection and its span, to Replace over it", () => {
    const read = {
      text: 'Build: We ship.',
      markdown: '- *Build:* We ship.',
      site: 'mail.google.com',
      span: { start: 4, end: 19 }
    }
    expect(rewriteRouteFor(read, { text: 'Build: We ship.', at, now: 1 })).toEqual({
      view: 'writing',
      text: 'Build: We ship.',
      markdown: '- *Build:* We ship.',
      target: at,
      span: { start: 4, end: 19 },
      rewrite: true,
      at: 1
    })
  })

  it('has no field for page text outside a box, so the panel copies', () => {
    const read = { text: 'A page.', site: 'example.com', editable: false as const }
    expect(rewriteRouteFor(read, { text: 'A page.', at, now: 1 })).toEqual({
      view: 'writing',
      text: 'A page.',
      rewrite: true,
      at: 1
    })
  })

  it("falls back to the menu's text when the page told nothing (Google Docs), else nothing", () => {
    expect(rewriteRouteFor(null, { text: 'Docs text', at, now: 1 })).toEqual({
      view: 'writing',
      text: 'Docs text',
      rewrite: true,
      at: 1
    })
    expect(rewriteRouteFor({ text: '  ', site: 'x' }, { text: '', at, now: 1 })).toBeNull()
  })
})
