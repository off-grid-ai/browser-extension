import { describe, expect, it } from 'vitest'
import { parseVoices, NUMERIC_SETTINGS, SettingsClient } from './settings'
import { reasoningBudgetLabel } from './text-settings'
describe('parseVoices', () => {
  it('reads the voice list', () => {
    expect(parseVoices('{"voices":["af_heart","",3,"bm_george"]}')).toEqual([
      'af_heart',
      'bm_george'
    ])
    expect(parseVoices('{}')).toEqual([])
  })
})

describe('thinking budget', () => {
  it('labels budgets as the desktop does', () => {
    expect([0, 512, 2048].map(reasoningBudgetLabel)).toEqual([
      'Auto (unrestricted)',
      '512 tokens',
      '2K tokens'
    ])
  })
})

describe('numeric settings display', () => {
  it('names each numeric control once', () => {
    expect(new Set(NUMERIC_SETTINGS.map((setting) => setting.key)).size).toBe(
      NUMERIC_SETTINGS.length
    )
  })
})

it('reads the voice list through the transport without a Text HTTP settings route', async () => {
  const urls: string[] = []
  const client = new SettingsClient(
    {
      request: async (url) => {
        urls.push(url)
        return {
          ok: true,
          status: 200,
          text: async () => '{"voices":["desktop-voice"]}',
          stream: async function* () {
            yield ''
          }
        }
      }
    },
    'http://desktop.test/v1'
  )
  expect(await client.voices()).toEqual({ ok: true, value: ['desktop-voice'] })
  expect(urls).toEqual(['http://desktop.test/v1/audio/voices'])
})
