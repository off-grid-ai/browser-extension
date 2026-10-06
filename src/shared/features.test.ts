import { describe, expect, it } from 'vitest'
import { parseModels } from './gateway/client'
import { featuresFrom, withToolProbe, NO_FEATURES } from './features'

// The body desktop model-server.ts handleModelsList returns when everything is installed:
// the LLM (tagged from llama-server capabilities), then the active image, speech (with its
// voices) and transcription picks. A contract guard for the fields features depend on.
const FULL = JSON.stringify({
  object: 'list',
  data: [
    { id: 'gemma-4', object: 'model', kind: 'vision', capabilities: ['multimodal', 'tools'] },
    { id: 'sd-turbo', object: 'model', kind: 'image' },
    { id: 'kokoro', object: 'model', kind: 'speech', voices: ['af_heart', 'bm_george'] },
    { id: 'ggml-base.bin', object: 'model', kind: 'transcription' }
  ]
})

describe('parseModels — capabilities and voices', () => {
  it('keeps capabilities and voices when present', () => {
    const [llm, , speech] = parseModels(FULL)
    expect(llm?.capabilities).toEqual(['multimodal', 'tools'])
    expect(speech?.voices).toEqual(['af_heart', 'bm_george'])
  })

  it('omits them when absent or malformed', () => {
    const [m] = parseModels(
      '{"data":[{"id":"a","kind":"chat","capabilities":"tools","voices":[1]}]}'
    )
    expect(m).toEqual({ id: 'a', ownedBy: 'local', kind: 'chat' })
  })
})

describe('featuresFrom', () => {
  it('offers everything the full desktop list supports', () => {
    expect(featuresFrom(parseModels(FULL))).toEqual({
      chat: true,
      vision: 'yes',
      tools: 'yes',
      imageGeneration: true,
      speech: true,
      voices: ['af_heart', 'bm_george'],
      transcription: true
    })
  })

  it('offers only chat when only a text model is installed', () => {
    const f = featuresFrom(parseModels('{"data":[{"id":"q","kind":"chat"}]}'))
    expect(f).toEqual({
      chat: true,
      vision: 'maybe',
      tools: 'maybe',
      imageGeneration: false,
      speech: false,
      voices: [],
      transcription: false
    })
  })

  it('reads vision from a capability tag as well as the kind', () => {
    const f = featuresFrom(
      parseModels('{"data":[{"id":"q","kind":"chat","capabilities":["vision"]}]}')
    )
    expect(f.vision).toBe('yes')
  })

  it('judges the chosen chat model, not the first one', () => {
    const models = parseModels(
      '{"data":[{"id":"a","kind":"chat"},{"id":"b","kind":"vision","capabilities":["tools"]}]}'
    )
    expect(featuresFrom(models, 'b')).toMatchObject({ vision: 'yes', tools: 'yes' })
    expect(featuresFrom(models, 'a')).toMatchObject({ vision: 'maybe', tools: 'maybe' })
    expect(featuresFrom(models, 'missing')).toMatchObject({ vision: 'maybe' })
  })

  it('still offers media when no chat model is loaded', () => {
    const f = featuresFrom(parseModels('{"data":[{"id":"k","kind":"speech"}]}'))
    expect(f).toMatchObject({ chat: false, vision: 'no', tools: 'no', speech: true, voices: [] })
  })

  it('offers nothing for an empty list', () => {
    expect(featuresFrom([])).toEqual(NO_FEATURES)
  })
})

describe('withToolProbe', () => {
  const remoteGemini = featuresFrom(
    [
      {
        id: 'remote-vision:s:google%2Fgemini',
        ownedBy: 'OpenRouter',
        kind: 'chat',
        capabilities: ['vision', 'tools']
      }
    ],
    'remote-vision:s:google%2Fgemini'
  )
  const untagged = featuresFrom(
    [{ id: 'local-gguf', ownedBy: 'local', kind: 'chat' }],
    'local-gguf'
  )

  it('keeps tools on for a model the desktop lists with tools, whatever the probe says', () => {
    // A reasoning model can spend a short probe thinking and call nothing.
    expect(withToolProbe(remoteGemini, 'no').tools).toBe('yes')
  })

  it('lets the probe decide only where the list cannot', () => {
    expect(withToolProbe(untagged, 'no').tools).toBe('no')
    expect(withToolProbe(untagged, 'yes').tools).toBe('yes')
    expect(withToolProbe(untagged, 'unknown').tools).toBe('maybe')
    expect(withToolProbe(untagged, undefined).tools).toBe('maybe')
  })
})
