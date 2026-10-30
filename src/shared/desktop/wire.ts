// The desktop's replies over the sealed link, read defensively: a field of the wrong type is
// dropped rather than trusted. Pure.

import type { DesktopTool } from './link'
import type { BridgeFeatures } from '../bridge/protocol'

/** What the desktop says this browser may use, or null for a reply that is not that. */
export function parseFeatures(raw: unknown): BridgeFeatures | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const f = raw as Record<string, unknown>
  const keys = ['pro', 'chats', 'tools', 'connectors', 'vault'] as const
  return keys.every((k) => typeof f[k] === 'boolean')
    ? ({
        browserChat: typeof f.browserChat === 'number' ? f.browserChat : 0,
        pro: f.pro,
        chats: f.chats,
        tools: f.tools,
        connectors: f.connectors,
        vault: f.vault,
        ...(f.browserTasks === true ? { browserTasks: true } : {}),
        ...(f.settingsWatch === true ? { settingsWatch: true } : {}),
        ...(f.writing === true ? { writing: true } : {})
      } as BridgeFeatures)
    : null
}

/** One desktop tool from tools.list, or null for one that is not usable. */
export function parseTool(raw: unknown): DesktopTool | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const t = raw as Record<string, unknown>
  if (typeof t.name !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(t.name)) {
    return null
  }
  const source = t.source === 'native' ? 'native' : 'connector'
  return {
    name: t.name,
    description: typeof t.description === 'string' ? t.description.slice(0, 2000) : '',
    parameters:
      typeof t.parameters === 'object' && t.parameters !== null
        ? (t.parameters as Record<string, unknown>)
        : { type: 'object', properties: {} },
    source,
    ...(source === 'connector' && typeof t.connector === 'string' ? { connector: t.connector } : {})
  }
}
