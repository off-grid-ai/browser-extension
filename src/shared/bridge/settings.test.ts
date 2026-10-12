import { describe, expect, it } from 'vitest'
import { isSettingsSection, parseSettingsPatch, SETTINGS_SECTIONS } from './settings'

describe('parseSettingsPatch', () => {
  it('keeps the listed keys with valid values and drops everything else', () => {
    expect(
      parseSettingsPatch('tasks', {
        web: { browserTarget: 'default_browser', screenshotSize: 'huge', apiKey: 'x' },
        computer: { enabledRails: ['ax', 'ax'], showPictureInPicture: true },
        groundingModelId: 'evil'
      })
    ).toEqual({
      web: { browserTarget: 'default_browser' },
      computer: { enabledRails: ['ax'], showPictureInPicture: true }
    })
  })

  it('refuses a patch with nothing valid in it', () => {
    expect(parseSettingsPatch('tasks', { web: { browserTarget: 'somewhere' } })).toBeNull()
    expect(parseSettingsPatch('image', 'size=1024')).toBeNull()
    expect(parseSettingsPatch('voice', [])).toBeNull()
    expect(parseSettingsPatch('tasks', { computer: { enabledRails: [] } })).toBeNull()
  })

  it('bounds the free-form values', () => {
    expect(
      parseSettingsPatch('image', {
        size: 1024,
        steps: 28,
        cfgScale: 6.5,
        seed: '42',
        negative: 'blurry',
        enhance: false
      })
    ).toEqual({
      size: 1024,
      steps: 28,
      cfgScale: 6.5,
      seed: '42',
      negative: 'blurry',
      enhance: false
    })
    expect(
      parseSettingsPatch('image', { size: 999, steps: 51, cfgScale: Infinity, seed: '1e9' })
    ).toBeNull()
    expect(parseSettingsPatch('image', { steps: 2.5, negative: 'x'.repeat(2001) })).toBeNull()
    expect(parseSettingsPatch('transcription', { language: 'en' })).toEqual({ language: 'en' })
    expect(parseSettingsPatch('transcription', { language: 'auto' })).toEqual({ language: 'auto' })
    expect(parseSettingsPatch('transcription', { language: '../etc' })).toBeNull()
    expect(parseSettingsPatch('voice', { voice: 'af_heart', ttsEnabled: false })).toEqual({
      voice: 'af_heart',
      ttsEnabled: false
    })
    expect(parseSettingsPatch('voice', { voice: 'a b' })).toBeNull()
  })

  it('needs a whole change for a tool switch or a connector', () => {
    expect(parseSettingsPatch('tools', { tool: { name: 'get_weather', enabled: false } })).toEqual({
      tool: { name: 'get_weather', enabled: false }
    })
    expect(parseSettingsPatch('tools', { tool: { name: 'get_weather' } })).toBeNull()
    expect(parseSettingsPatch('tools', { enabled: true })).toEqual({ enabled: true })
    expect(
      parseSettingsPatch('connectors', { add: { name: 'Notes', url: 'https://mcp.example/x' } })
    ).toEqual({ add: { name: 'Notes', url: 'https://mcp.example/x' } })
    expect(
      parseSettingsPatch('connectors', { add: { name: 'Notes', url: 'file:///x' } })
    ).toBeNull()
    // An account is signed in to on the desktop: its internal identity is not a web connector.
    expect(
      parseSettingsPatch('connectors', {
        add: {
          name: 'Google',
          url: 'https://gmailmcp.googleapis.com/mcp/v1?offgrid-services=workspace'
        }
      })
    ).toBeNull()
    expect(
      parseSettingsPatch('connectors', { add: { name: ' ', url: 'https://a.test' } })
    ).toBeNull()
    expect(parseSettingsPatch('connectors', { setEnabled: { id: 'c1', enabled: true } })).toEqual({
      setEnabled: { id: 'c1', enabled: true }
    })
    expect(parseSettingsPatch('connectors', { remove: 'c1' })).toEqual({ remove: 'c1' })
  })

  it('names the sections it serves', () => {
    expect(SETTINGS_SECTIONS.every(isSettingsSection)).toBe(true)
    expect(isSettingsSection('remote')).toBe(true)
    expect(isSettingsSection('secrets')).toBe(false)
    expect(isSettingsSection('text')).toBe(true)
  })

  it('switches the remote server by id, or off, and nothing else', () => {
    expect(parseSettingsPatch('remote', { use: 'lab-1' })).toEqual({ use: 'lab-1' })
    expect(parseSettingsPatch('remote', { off: true })).toEqual({ off: true })
    expect(parseSettingsPatch('remote', { off: false })).toBeNull()
    expect(parseSettingsPatch('remote', { use: 'a b' })).toBeNull()
    expect(parseSettingsPatch('remote', { endpoint: 'https://evil.test' })).toBeNull()
  })

  it('takes model picks for tasks as ids, with an empty decision model meaning the default', () => {
    expect(
      parseSettingsPatch('tasks', { grounding: 'ui-tars', web: { decisionModelId: '' } })
    ).toEqual({ grounding: 'ui-tars', web: { decisionModelId: '' } })
    expect(parseSettingsPatch('tasks', { grounding: '' })).toBeNull()
    expect(parseSettingsPatch('tasks', { computer: { decisionModelId: 'a b' } })).toBeNull()
  })
})

describe('Text bridge patches', () => {
  it('refuses system prompt changes and keeps other valid Text changes', () => {
    expect(parseSettingsPatch('text', { systemPrompt: 'Answer briefly.' })).toBeNull()
    expect(parseSettingsPatch('text', { systemPrompt: '' })).toBeNull()
    expect(
      parseSettingsPatch('text', { systemPrompt: 'Answer briefly.', temperature: 0.3 })
    ).toEqual({ temperature: 0.3 })
  })

  it('accepts bounded budgets without deciding offered choices and strips Desktop derived data', () => {
    expect(
      parseSettingsPatch('text', {
        reasoningBudget: 777,
        maxTokens: 128,
        speculativeDecoding: 'draft',
        options: {},
        activeModelId: 'x',
        availability: { agent: true },
        modelsByTab: {}
      })
    ).toEqual({ reasoningBudget: 777, maxTokens: 128, speculativeDecoding: 'draft' })
    expect(
      parseSettingsPatch('text', {
        reasoningBudget: -1,
        ctxSize: Infinity,
        draftModel: '/etc/file'
      })
    ).toBeNull()
  })
})
