// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { ID_ATTR, snapshotPage } from './snapshot'
import {
  aimAt,
  glideMs,
  pointerImage,
  pointerPresses,
  pointerTarget,
  POINTER_VISUAL,
  type PointedRequest,
  isPageIcon,
  TAB_ICON_ID
} from './pointer'

beforeEach(() => {
  document.body.innerHTML = `
    <label for="q">Search</label><input id="q">
    <button>Go</button>`
  snapshotPage(document, () => true)
})

const idOf = (el: Element | null) => Number(el?.getAttribute(ID_ATTR))

describe('pointerTarget', () => {
  it("goes to the element the panel's agent clicks or types into", () => {
    const button = document.querySelector('button')
    const input = document.querySelector('input')
    const click: PointedRequest = { type: 'agent.act', action: { tool: 'click', id: idOf(button) } }
    const type: PointedRequest = {
      type: 'agent.act',
      action: { tool: 'type', id: idOf(input), text: 'boots', submit: false }
    }
    expect(pointerTarget(document, click)).toBe(button)
    expect(pointerTarget(document, type)).toBe(input)
  })

  it("goes to the element the desktop's web task names by ref", () => {
    const button = document.querySelector('button')
    const req: PointedRequest = {
      type: 'page.call',
      tool: 'browser_click',
      args: { ref: `e${idOf(button)}` }
    }
    expect(pointerTarget(document, req)).toBe(button)
  })

  it('stays put for steps that act on no element, or on a stale one', () => {
    const scroll: PointedRequest = {
      type: 'agent.act',
      action: { tool: 'scroll', direction: 'down' }
    }
    const key: PointedRequest = {
      type: 'page.call',
      tool: 'browser_press_key',
      args: { key: 'Enter' }
    }
    const stale: PointedRequest = {
      type: 'page.call',
      tool: 'browser_click',
      args: { ref: 'e999' }
    }
    const noRef: PointedRequest = { type: 'page.call', tool: 'browser_click', args: {} }
    for (const req of [scroll, key, stale, noRef]) {
      expect(pointerTarget(document, req)).toBeNull()
    }
  })
})

describe('pointerPresses', () => {
  it('presses for a click or typing, and only arrives for a hover', () => {
    expect(pointerPresses({ type: 'agent.act', action: { tool: 'click', id: 1 } })).toBe(true)
    expect(pointerPresses({ type: 'page.call', tool: 'browser_type', args: {} })).toBe(true)
    expect(pointerPresses({ type: 'page.call', tool: 'browser_hover', args: {} })).toBe(false)
  })
})

describe('glideMs', () => {
  it("glides as the desktop's pointer does: longer for farther, within bounds", () => {
    expect(glideMs({ x: 0, y: 0 }, { x: 1, y: 1 })).toBe(0)
    expect(glideMs({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(120)
    expect(glideMs({ x: 0, y: 0 }, { x: 500, y: 0 })).toBe(185)
    expect(glideMs({ x: 0, y: 0 }, { x: 3000, y: 0 })).toBe(240)
  })
})

describe('aimAt', () => {
  it("aims at the element's middle", () => {
    expect(
      aimAt({ left: 100, top: 50, width: 40, height: 20 }, { width: 800, height: 600 })
    ).toEqual({ x: 120, y: 60 })
  })

  it('keeps the pointer on screen for an element taller or wider than the view', () => {
    expect(
      aimAt({ left: -500, top: 100, width: 200, height: 3000 }, { width: 800, height: 600 })
    ).toEqual({ x: 4, y: 596 })
  })
})

describe('pointerImage', () => {
  it('is a CSS image, never markup a page could block, in the brand colours', () => {
    const image = pointerImage()
    expect(image.startsWith('url("data:image/svg+xml,')).toBe(true)
    const svg = decodeURIComponent(image.slice('url("data:image/svg+xml,'.length, -2))
    expect(svg).toContain(`fill="${POINTER_VISUAL.fill}"`)
    expect(svg).toContain(`stroke="${POINTER_VISUAL.stroke}"`)
    expect(svg.match(/<path /g)).toHaveLength(POINTER_VISUAL.paths.length)
  })
})

describe('the tab icon while Off Grid AI drives the tab', () => {
  it("knows the page's own icons from the one put up for the task", () => {
    const link = (rel: string, id = ''): Element => {
      const el = document.createElement('link')
      el.setAttribute('rel', rel)
      if (id) el.id = id
      return el
    }
    expect(isPageIcon(link('icon'))).toBe(true)
    expect(isPageIcon(link('shortcut icon'))).toBe(true)
    expect(isPageIcon(link('apple-touch-icon'))).toBe(false)
    expect(isPageIcon(link('stylesheet'))).toBe(false)
    expect(isPageIcon(link('icon', TAB_ICON_ID))).toBe(false)
    expect(isPageIcon(document.createElement('div'))).toBe(false)
  })
})
