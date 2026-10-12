// Password-fill contracts. Missing site bindings or caller tab ids fail closed.
const isSecret = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 1024

export interface PasswordFillRequest {
  readonly type: 'vault.fillPassword'
  readonly password: string
  readonly isTrusted: boolean
  readonly tabId: number
  readonly origin: string
}

export interface NewPasswordRequest {
  readonly type: 'autofill.newPassword'
  readonly origin: string
  readonly password: string
  readonly isTrusted: boolean
}

export function parseNewPassword(p: Record<string, unknown>): NewPasswordRequest | null {
  return isSecret(p.password) &&
    typeof p.isTrusted === 'boolean' &&
    typeof p.origin === 'string' &&
    p.origin !== ''
    ? {
        type: 'autofill.newPassword',
        password: p.password,
        isTrusted: p.isTrusted,
        origin: p.origin
      }
    : null
}

export function parsePasswordFill(p: Record<string, unknown>): PasswordFillRequest | null {
  const values = parseNewPassword(p)
  return values && Number.isInteger(p.tabId) && (p.tabId as number) >= 0
    ? { ...values, type: 'vault.fillPassword', tabId: p.tabId as number }
    : null
}
