// Which response answers which vault request. Pure: the single source of truth for ResponseMap.

import type { ResponseFor, VaultRequestType, VaultResponse, VaultResponseType } from './types'

/** The success response type each request expects. Single source of truth for ResponseMap. */
export const EXPECTED_RESPONSE: Readonly<Record<VaultRequestType, VaultResponseType>> = {
  generatePassword: 'password',
  strength: 'strength',
  importCsv: 'imported',
  exportCsv: 'exported',
  previewTotp: 'totp',
  hello: 'status',
  status: 'status',
  requestUnlock: 'status',
  lock: 'status',
  match: 'matches',
  reveal: 'credential',
  list: 'items',
  get: 'item',
  create: 'saved',
  update: 'saved',
  delete: 'deleted',
  share: 'shareShown',
  saveLogin: 'saved',
  loginStatus: 'loginStatus',
  saveCard: 'saved',
  cardStatus: 'loginStatus',
  generateTotp: 'totp',
  audit: 'audit',
  pairingCode: 'pairing'
}

/** True when `res` is a legal answer to a request of type `req`: its success type, or denied/error. */
export function isResponseFor<T extends VaultRequestType>(
  req: T,
  res: VaultResponse
): res is ResponseFor<T> {
  return res.type === 'denied' || res.type === 'error' || res.type === EXPECTED_RESPONSE[req]
}
