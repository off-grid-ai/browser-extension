import { describe, it, expect, vi, afterEach } from 'vitest'
import { probeDesktopModels } from './model-probe'
import { mediaLink } from './media-link'
import { createDesktopMedia } from '../../../e2e/fixtures/desktop-media'
import { createManagementState } from '../../../e2e/fixtures/management'
import { validateInventory } from '../bridge/media-validation'

afterEach(() => vi.unstubAllGlobals())
describe('sealed panel model probe', () => {
  it('uses sealed inventory and voices without fetch', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const stub = createDesktopMedia()
    const rpc = vi.fn(async (method, params) => stub(method, params))
    const result = await probeDesktopModels(mediaLink(rpc))
    expect(result.reachable).toBe(true)
    expect(result.reachable && result.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'kokoro',
          kind: 'speech',
          voices: ['af_heart', 'bm_george']
        }),
        expect.objectContaining({ id: 'stub-model', kind: 'chat', ownedBy: 'Off Grid' }),
        expect.objectContaining({ id: 'remote-gemini', kind: 'vision' }),
        expect.objectContaining({ id: 'stub-image', kind: 'image', ownedBy: 'local' }),
        expect.objectContaining({ id: 'whisper-base', kind: 'transcription' }),
        expect.objectContaining({ id: 'stub-grounder', kind: 'unknown' })
      ])
    )
    expect(rpc.mock.calls).toEqual([
      ['models.inventory', {}],
      ['audio.voices', {}]
    ])
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('keeps active runtime ids absent from the catalog', async () => {
    const state = createManagementState()
    state.active.text = '/path/runtime.gguf'
    const result = await probeDesktopModels(
      mediaLink(async (method, params) =>
        createDesktopMedia(state)(
          method as Parameters<ReturnType<typeof createDesktopMedia>>[0],
          params
        )
      )
    )
    expect(result.reachable && result.models).toContainEqual({
      id: '/path/runtime.gguf',
      kind: 'chat',
      ownedBy: 'local'
    })
  })
  it('reports no active model and Desktop unavailable', async () => {
    const state = createManagementState()
    state.active.text = null
    const voices = vi.fn(async () => [])
    const result = await probeDesktopModels({
      modelInventory: async () =>
        validateInventory(await createDesktopMedia(state)('models.inventory', {})),
      voices
    })
    expect(result).toMatchObject({ reachable: false, error: { kind: 'no-model-active' } })
    expect(voices).not.toHaveBeenCalled()
    expect(
      await probeDesktopModels({
        modelInventory: async () => {
          throw new Error('offline')
        },
        voices
      })
    ).toMatchObject({ reachable: false, error: { kind: 'gateway-unreachable' } })
  })
  it('maps other and chat catalog kinds and excludes uninstalled models', async () => {
    const value = validateInventory(await createDesktopMedia()('models.inventory', {}))
    value.catalog.push(
      { ...value.catalog[0]!, id: 'other', kind: 'other' },
      { ...value.catalog[0]!, id: 'chat', kind: 'chat' }
    )
    value.installed.push('other', 'chat')
    const result = await probeDesktopModels({
      modelInventory: async () => value,
      voices: async () => []
    })
    expect(result.reachable && result.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'other', kind: 'unknown' }),
        expect.objectContaining({ id: 'chat', kind: 'chat' })
      ])
    )
    expect(result.reachable && result.models.some((m) => m.id === 'stub-huge')).toBe(false)
  })
})
