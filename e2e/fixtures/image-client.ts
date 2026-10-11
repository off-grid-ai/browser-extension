import { call, type GatewayResult } from '../../src/shared/gateway/call'
import { classify, type ClassifiedError } from '../../src/shared/gateway/errors'
import type { Transport } from '../../src/shared/gateway/client'

export function imageBody(prompt: string): string {
  return JSON.stringify({ prompt, response_format: 'b64_json' })
}

export function parseImage(body: string): string {
  const parsed = JSON.parse(body) as { data?: Array<{ b64_json?: unknown }> }
  const b64 = parsed.data?.[0]?.b64_json
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(b64)) {
    throw new Error('Image response had no image.')
  }
  return `data:image/png;base64,${b64}`
}

/** The image-generation failure the gateway sends as a 501 when no diffusion model exists. */
const NO_IMAGE_MODEL: ClassifiedError = {
  kind: 'no-model-active',
  message:
    'No image model is installed. Install one from Models in Off Grid AI Desktop, then try again.',
  retryable: false
}

export function generateImage(
  transport: Transport,
  baseUrl: string,
  prompt: string
): Promise<GatewayResult<string>> {
  return call(transport, {
    url: `${baseUrl}/images/generations`,
    init: {
      method: 'POST',
      body: imageBody(prompt),
      headers: { 'content-type': 'application/json' }
    },
    parse: parseImage,
    onFailure: (status, body) => (status === 501 ? NO_IMAGE_MODEL : classify({ status, body }))
  })
}
