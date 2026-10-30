import { describe, expect, it } from 'vitest'
import { PANEL_ROUTE_TTL_MS, readPanelRoute, vaultRouteFor } from './panel-route'

describe('the vault route from the in-field menu', () => {
  it('searches the vault for the site host name', () => {
    expect(vaultRouteFor('https://shop.example.test', 5)).toEqual({
      view: 'vault',
      query: 'shop.example.test',
      at: 5
    })
    expect(vaultRouteFor('nonsense', 5).query).toBe('')
  })

  it('is taken while fresh and ignored once stale, from the future, or damaged', () => {
    const route = vaultRouteFor('http://127.0.0.1:7878', 1000)
    expect(readPanelRoute(route, 1000 + PANEL_ROUTE_TTL_MS)).toEqual(route)
    expect(readPanelRoute(route, 1001 + PANEL_ROUTE_TTL_MS)).toBeNull()
    expect(readPanelRoute(route, 999)).toBeNull()
    for (const bad of [
      null,
      'x',
      { view: 'settings', query: '', at: 1000 },
      { view: 'vault', at: 1000 }
    ]) {
      expect(readPanelRoute(bad, 1000)).toBeNull()
    }
  })

  it('caps a long search at a host name length', () => {
    const route = readPanelRoute({ view: 'vault', query: 'a'.repeat(400), at: 1 }, 1)
    expect(route?.view === 'vault' ? route.query : '').toHaveLength(253)
  })
})
