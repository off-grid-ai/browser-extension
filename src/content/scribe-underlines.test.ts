// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createUnderlines, type Underline, type UnderlineLayer } from './scribe-underlines'

const rect = (left: number, top = 10) => ({ left, top, width: 40, height: 18 })
const line = (id: string, left: number, more: Partial<Underline> = {}): Underline => ({
  id,
  rect: rect(left),
  category: 'spelling',
  ...more
})

let box: HTMLElement
let layer: UnderlineLayer
const lines = (id?: string) =>
  [...box.querySelectorAll<HTMLElement>('.ogs-underline')].filter(
    (n) => id === undefined || n.dataset.issue === id
  )

beforeEach(() => {
  box = document.createElement('div')
  layer = createUnderlines(box)
})

describe('underlines kept across updates', () => {
  it('draws a new issue in, and keeps a shown one without drawing it again', () => {
    layer.draw([line('a', 0)])
    const first = lines('a')[0]!
    expect(first.dataset.drawn).toBeUndefined()

    layer.draw([line('a', 4), line('b', 80)])
    expect(lines('a')[0]).toBe(first)
    expect(first.dataset.drawn).toBe('')
    // Placement is this layer's whole output, not styling: a kept line moves with its word.
    expect(first.style.left).toBe('4px')
    expect(lines('b')[0]!.dataset.drawn).toBeUndefined()
  })

  it('keeps each line of an issue that spans lines, and drops a fixed issue', () => {
    layer.draw([line('a', 0), line('a', 0, { rect: rect(0, 40) }), line('b', 80)])
    const [one, two] = lines('a')
    layer.draw([line('a', 0), line('a', 0, { rect: rect(0, 40) })])
    expect(lines('a')).toEqual([one, two])
    expect(lines('b')).toHaveLength(0)
  })

  it('marks the category and the open card, and clears active when the card closes', () => {
    layer.draw([line('a', 0, { category: 'clarity', active: true })])
    const node = lines('a')[0]!
    expect(node.dataset.category).toBe('clarity')
    expect(node.dataset.active).toBe('')
    layer.draw([line('a', 0, { category: 'clarity' })])
    expect(node.dataset.active).toBeUndefined()
  })
})

describe('the lit issue', () => {
  it("marks every line of the conductor's lit issue, and only it", () => {
    layer.draw([line('a', 0), line('a', 0, { rect: rect(0, 40) }), line('b', 80)])
    layer.light('a')
    expect(lines('a').every((n) => n.dataset.hover === '')).toBe(true)
    expect(lines('b')[0]!.dataset.hover).toBeUndefined()
    layer.light(null)
    expect(lines().some((n) => n.dataset.hover !== undefined)).toBe(false)
  })

  it('keeps the pointer hover when the conductor rests, and stays lit across a redraw', () => {
    layer.draw([line('a', 0, { hover: true }), line('b', 80)])
    layer.light('b')
    layer.light(null)
    expect(lines('a')[0]!.dataset.hover).toBe('')
    layer.light('b')
    layer.draw([line('a', 0), line('b', 82)])
    expect(lines('b')[0]!.dataset.hover).toBe('')
    expect(lines('a')[0]!.dataset.hover).toBeUndefined()
  })
})
