import { describe, expect, it, vi } from 'vitest'
import {
  boundFill,
  confirmedSaveOrigin,
  originUnchanged,
  PAGE_CHANGED,
  type FillReply
} from './bound-fill'

const target = { tabId: 7, origin: 'https://shop.test' }
const success: FillReply = { ok: true, filled: 2, origin: target.origin, username: 'demo' }
const changed = { ok: false, reason: PAGE_CHANGED }

function ports(reply = success) {
  return {
    readUrl: vi.fn().mockResolvedValue(`${target.origin}/signup`),
    send: vi.fn().mockResolvedValue(reply),
    save: vi.fn().mockResolvedValue({ ok: true, filled: 2 })
  }
}

describe('origin-bound fills', () => {
  it('does not fill or save after navigation between scan and fill', async () => {
    const deps = ports()
    deps.readUrl.mockResolvedValue('https://other.test/')
    expect(await boundFill(target, deps)).toEqual(changed)
    expect(deps.send).not.toHaveBeenCalled()
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('reads the browser record after preparing the content script', async () => {
    const deps = ports()
    const prepare = vi.fn(async () => {
      deps.readUrl.mockResolvedValue('https://other.test/')
    })
    expect(await boundFill(target, { ...deps, prepare })).toEqual(changed)
    expect(prepare).toHaveBeenCalledWith(target.tabId)
    expect(deps.send).not.toHaveBeenCalled()
  })

  it('does not save after navigation between fill and save', async () => {
    const deps = ports()
    deps.readUrl.mockResolvedValueOnce(target.origin).mockResolvedValueOnce('https://other.test')
    expect(await boundFill(target, deps)).toEqual(changed)
    expect(deps.send).toHaveBeenCalledOnce()
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('saves under the origin confirmed by the content reply', async () => {
    const deps = ports()
    expect(await boundFill(target, deps)).toEqual({ ok: true, filled: 2 })
    expect(deps.readUrl.mock.calls).toEqual([[7], [7]])
    expect(deps.save).toHaveBeenCalledWith(success)
  })

  it.each([undefined, 'https://other.test'])(
    'does not save with unconfirmed origin %s',
    async (origin) => {
      const reply: FillReply = { ok: true, filled: 2, ...(origin ? { origin } : {}) }
      const deps = ports(reply)
      expect(await boundFill(target, deps)).toEqual(changed)
      expect(deps.save).not.toHaveBeenCalled()
    }
  )

  it('targets the supplied tab id when the active tab changes', async () => {
    const deps = ports()
    expect(await boundFill(target, { readUrl: deps.readUrl, send: deps.send })).toEqual({
      ok: true,
      filled: 2
    })
    expect(deps.readUrl).toHaveBeenCalledWith(7)
    expect(deps.send).toHaveBeenCalledWith(target)
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('returns the page-change text for a content refusal during message delivery', async () => {
    const deps = ports({ ok: false, reason: 'wrong_site' })
    expect(await boundFill(target, deps)).toEqual(changed)
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('keeps other content refusals visible', async () => {
    const deps = ports({ ok: false, reason: 'no_matching_form' })
    expect(await boundFill(target, deps)).toEqual({
      ok: false,
      reason: 'No form on this page fits that entry.'
    })
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('aborts when the browser no longer has the tab', async () => {
    const deps = ports()
    deps.readUrl.mockRejectedValue(new Error('Tab closed'))
    expect(await boundFill(target, deps)).toEqual(changed)
    expect(deps.send).not.toHaveBeenCalled()
  })

  it('aborts when the tab disappears before saving', async () => {
    const deps = ports()
    deps.readUrl.mockResolvedValueOnce(target.origin).mockRejectedValueOnce(new Error('Tab closed'))
    expect(await boundFill(target, deps)).toEqual(changed)
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('reports navigation when delivery fails after the final browser check', async () => {
    const deps = ports()
    deps.send.mockImplementation(async () => {
      deps.readUrl.mockResolvedValue('https://other.test')
      throw new Error('Page unloaded')
    })
    expect(await boundFill(target, deps)).toEqual(changed)
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('keeps transport errors visible when the origin is unchanged', async () => {
    const deps = ports()
    deps.send.mockRejectedValue(new Error('No access to the tab.'))
    expect(await boundFill(target, deps)).toEqual({ ok: false, reason: 'No access to the tab.' })
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('fails closed when script preparation and the browser lookup fail', async () => {
    const deps = ports()
    deps.readUrl.mockRejectedValue(new Error('Tab closed'))
    expect(
      await boundFill(target, {
        ...deps,
        prepare: async () => {
          throw new Error('Tab closed')
        }
      })
    ).toEqual(changed)
    expect(deps.send).not.toHaveBeenCalled()
  })

  it('requires a nonempty successful fill before saving', () => {
    expect(confirmedSaveOrigin({ ...success, ok: false }, target.origin)).toBeNull()
    expect(confirmedSaveOrigin({ ...success, filled: 0 }, target.origin)).toBeNull()
    expect(confirmedSaveOrigin({ ok: true, origin: target.origin }, target.origin)).toBeNull()
  })

  it('compares exact origins, allows path changes, and rejects missing or unsafe URLs', () => {
    expect(originUnchanged(`${target.origin}/next`, target.origin)).toBe(true)
    for (const url of [
      undefined,
      '',
      'http://shop.test',
      'https://sub.shop.test',
      'https://shop.test:444'
    ]) {
      expect(originUnchanged(url, target.origin)).toBe(false)
    }
  })
})
