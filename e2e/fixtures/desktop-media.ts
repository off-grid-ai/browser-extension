// Synthetic Desktop responses for the sealed media methods. No HTTP media routes.
import { CATALOG, createManagementState, type ManagementState } from './management'
import { MODEL_TABS } from '../../src/shared/capabilities'
import type {
  ModelsInventoryResponse,
  ModelCatalogEntry,
  ModelsActivateResponse,
  AudioVoicesResponse,
  AudioTranscribeResponse,
  AudioSpeakResponse
} from '../../src/shared/bridge/media-protocol'
import {
  validateActivation,
  validateSpeakRequest,
  validateTranscribeRequest
} from '../../src/shared/bridge/media-validation'

const WAV_B64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='

export function createDesktopMedia(state: ManagementState = createManagementState()) {
  const catalog: ModelCatalogEntry[] = CATALOG.models.map((m) => ({
    id: m.id,
    name: m.name,
    kind: m.kind as ModelCatalogEntry['kind'],
    ...(m.org ? { org: m.org } : {}),
    ...(m.params === undefined ? {} : { params: `${m.params}B` }),
    tags: m.tags ?? [],
    sizeBytes: m.files?.reduce((n, f) => n + f.sizeBytes, 0) ?? 0,
    comingSoon: false,
    remote: Boolean(m.remoteServerId),
    vision: m.kind === 'vision' || (m.tags ?? []).includes('Vision'),
    files: m.files?.map((f) => f.name) ?? []
  }))
  const inventory = (): ModelsInventoryResponse => ({
    catalog,
    installed: [...state.installed],
    active: Object.fromEntries(
      MODEL_TABS.map((kind) => [kind, state.active[kind === 'voice' ? 'speech' : kind] ?? null])
    ) as ModelsInventoryResponse['active'],
    activeIds: catalog
      .filter((m) =>
        Object.values(state.active).some((id) => m.id === id || m.files.includes(id ?? ''))
      )
      .map((m) => m.id),
    taskRoles: { tasks: [], badges: {} }
  })
  const handlers = {
    'models.inventory': (): ModelsInventoryResponse => inventory(),
    'models.activate': (params: Record<string, unknown>): ModelsActivateResponse => {
      const { id, kind } = validateActivation(params)
      if (!state.installed.has(id)) throw new Error('Model is not installed')
      const file = catalog.find((m) => m.id === id)?.files[0]
      state.active[kind === 'voice' ? 'speech' : kind] = kind === 'image' && file ? file : id
      return { success: true }
    },
    'audio.voices': (): AudioVoicesResponse => ({ voices: ['af_heart', 'bm_george'] }),
    'audio.transcribe': (params: Record<string, unknown>): AudioTranscribeResponse => {
      validateTranscribeRequest(params)
      return { text: 'what is on this page' }
    },
    'audio.speak': (params: Record<string, unknown>): AudioSpeakResponse => {
      validateSpeakRequest(params)
      return { audio: WAV_B64, mimeType: 'audio/wav' }
    }
  }
  return async (
    method: keyof typeof handlers,
    params: Record<string, unknown>
  ): Promise<unknown> => {
    const result = handlers[method](params)
    state.log.push(`${method} ${JSON.stringify(params)}`)
    return result
  }
}
