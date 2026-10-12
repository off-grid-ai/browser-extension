// The demo desktop's settings (Settings > Desktop > Demo desktop, and the e2e stub gateway).
// Sample values only. Applies a validated patch the way Off Grid AI Desktop does: a section is
// merged, a tool switch flips one tool, a connector change adds, toggles or removes one.

import {
  TASK_STRATEGIES,
  TASK_CONTEXTS,
  SCREENSHOT_SIZES,
  VISUAL_HISTORY,
  CHECKPOINTS,
  RAILS,
  BROWSER_TARGETS,
  type SettingsBySection,
  type SettingsSection
} from '../../../src/shared/bridge/settings'

type Patch = Record<string, unknown>

function initial(): SettingsBySection {
  const task = {
    modelStrategy: 'same_as_chat',
    context: 'auto',
    screenshotSize: 'large',
    visualHistoryFrames: 1,
    checkpointInterval: 8
  }
  return {
    text: {
      temperature: 0.7,
      ctxSize: 16384,
      maxTokens: 0,
      maxToolCalls: 25,
      reasoningBudget: 0,
      speculativeDecoding: 'off',
      systemPrompt: '',
      activeModelId: 'demo-chat',
      availability: { vision: true, agent: true },
      options: {
        thinkingBudgets: [0, 512, 1024, 2048, 4096, 8192],
        speculativeModes: [
          { value: 'off', label: 'Off', disabled: false },
          { value: 'ngram', label: 'N-gram', disabled: false },
          { value: 'mtp', label: 'MTP', disabled: true }
        ],
        draftModels: [],
        dflashModels: []
      },
      modelsByTab: { text: [{ id: 'demo-chat', label: 'Demo chat', active: true }] }
    },
    remote: {
      active: false,
      activeServerId: null,
      servers: [
        {
          id: 'demo-lab',
          name: 'Lab server (demo)',
          host: 'lab.example.test',
          model: 'Qwen 32B',
          available: true
        }
      ]
    },
    tasks: {
      options: {
        contexts: TASK_CONTEXTS,
        screenshotSizes: SCREENSHOT_SIZES,
        visualHistory: VISUAL_HISTORY,
        checkpoints: CHECKPOINTS,
        rails: RAILS,
        browserTargets: BROWSER_TARGETS
      },
      strategies: TASK_STRATEGIES.map((value) => ({
        value,
        available: true,
        decision: value.startsWith('decision_')
          ? [{ id: 'demo-decider', label: 'Decider 2B (demo)' }]
          : [],
        grounding:
          value === 'same_as_chat' || value === 'decision_plus_reasoning'
            ? []
            : [{ id: 'demo-grounder', label: 'UI-TARS 7B (demo)' }],
        reasoner: value === 'separate_specialist' ? [] : [{ id: 'demo-chat', label: 'Demo chat' }]
      })),
      grounding: 'demo-grounder',
      groundingChoices: [{ id: 'demo-grounder', label: 'UI-TARS 7B (demo)' }],
      decisionChoices: [{ id: 'demo-decider', label: 'Decider 2B (demo)' }],
      web: { ...task, browserTarget: 'in_app', decisionModelId: '' },
      computer: {
        ...task,
        modelStrategy: 'text_plus_specialist',
        showPictureInPicture: false,
        enabledRails: ['vision'],
        decisionModelId: ''
      }
    },
    tools: {
      enabled: true,
      tools: [
        { name: 'get_weather', description: 'Weather for a place (demo).', enabled: true },
        { name: 'calendar_list', description: 'Upcoming events (demo).', enabled: true },
        { name: 'send_email', description: 'Draft and send email (demo).', enabled: false }
      ]
    },
    connectors: {
      connectors: [
        {
          id: 'demo-notes',
          name: 'Notes (demo)',
          url: 'https://mcp.example.test/notes',
          enabled: true
        },
        {
          id: 'demo-google',
          name: 'Google (demo@example.com)',
          url: 'https://gmailmcp.googleapis.com/mcp/v1?offgrid-services=workspace',
          enabled: true,
          liveOnly: true,
          health: 'connected',
          services: ['Gmail', 'Calendar'],
          missing: ['Drive']
        },
        {
          id: 'demo-microsoft',
          name: 'Microsoft (demo@example.org)',
          url: 'offgrid-microsoft://workspace',
          enabled: true,
          liveOnly: true,
          health: 'needs-sign-in',
          services: ['Outlook'],
          missing: []
        },
        {
          id: 'demo-vault',
          name: 'Obsidian (Demo vault)',
          url: 'offgrid-obsidian://demo',
          enabled: true,
          liveOnly: true,
          health: 'connected',
          services: [],
          missing: []
        }
      ]
    },
    image: {
      model: 'demo-image',
      size: 512,
      steps: 28,
      cfgScale: 7,
      seed: '',
      negative: '',
      enhance: true
    },
    transcription: {
      language: 'auto',
      languages: [
        { code: 'auto', label: 'Detect automatically' },
        { code: 'en', label: 'English' },
        { code: 'de', label: 'German' },
        { code: 'hi', label: 'Hindi' }
      ]
    },
    voice: { ttsEnabled: true, voice: 'af_heart', speed: 1 }
  }
}

const merge = <T extends object>(base: T, patch: unknown): T =>
  ({ ...base, ...(patch as object) }) as T

function applyTools(s: SettingsBySection['tools'], p: Patch): SettingsBySection['tools'] {
  const tool = p.tool as { name: string; enabled: boolean } | undefined
  return {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : s.enabled,
    tools: s.tools.map((t) => (tool && t.name === tool.name ? { ...t, enabled: tool.enabled } : t))
  }
}

function applyConnectors(
  s: SettingsBySection['connectors'],
  p: Patch,
  newId: () => string
): SettingsBySection['connectors'] {
  const add = p.add as { name: string; url: string } | undefined
  const toggle = p.setEnabled as { id: string; enabled: boolean } | undefined
  const list = s.connectors
    .filter((c) => c.id !== p.remove)
    .map((c) => (toggle && c.id === toggle.id ? { ...c, enabled: toggle.enabled } : c))
  return { connectors: add ? [...list, { id: newId(), ...add, enabled: true }] : list }
}

export interface StubSettings {
  read<S extends SettingsSection>(section: S): SettingsBySection[S]
  write(section: SettingsSection, patch: Patch): void
}

export function createStubSettings(): StubSettings {
  const s = initial()
  let next = 0
  const newId = () => `demo-${++next}`
  return {
    read: (section) => structuredClone(s[section]),
    write(section, patch) {
      if (section === 'tasks') {
        s.tasks = {
          ...s.tasks,
          ...(typeof patch.grounding === 'string' ? { grounding: patch.grounding } : {}),
          web: merge(s.tasks.web, patch.web),
          computer: merge(s.tasks.computer, patch.computer)
        }
      } else if (section === 'remote') {
        s.remote = {
          ...s.remote,
          active: patch.off !== true && (typeof patch.use === 'string' || s.remote.active),
          activeServerId:
            patch.off === true ? null : ((patch.use as string) ?? s.remote.activeServerId)
        }
      } else if (section === 'tools') {
        s.tools = applyTools(s.tools, patch)
      } else if (section === 'connectors') {
        s.connectors = applyConnectors(s.connectors, patch, newId)
      } else {
        ;(s as unknown as Record<string, unknown>)[section] = merge(s[section] ?? {}, patch)
      }
    }
  }
}
