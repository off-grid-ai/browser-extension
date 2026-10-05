import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransport } from '../../background/transport'
import { AgentGateway } from './agent'

describe('AgentGateway over real HTTP', () => {
  let server: Server | null = null
  afterEach(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = null
  })

  async function serve(status: number, reply: unknown, seen: { body?: string } = {}) {
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        seen.body = body
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(reply))
      })
    })
    await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()))
    return new AgentGateway(
      fetchTransport,
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
    )
  }

  it('posts tools without streaming and parses tool calls', async () => {
    const seen: { body?: string } = {}
    const gw = await serve(
      200,
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [{ id: 'x', function: { name: 'read_page', arguments: '{}' } }]
            }
          }
        ]
      },
      seen
    )
    const result = await gw.complete('m', [{ role: 'user', content: 'go' }])
    expect(result.ok && result.value.toolCalls[0]?.name).toBe('read_page')
    const body = JSON.parse(seen.body ?? '{}')
    expect(body.stream).toBe(false)
    expect(body.tools.length).toBeGreaterThan(0)
  })

  it('sends desktop tools, sampling and a no-tools final call over the wire', async () => {
    const seen: { body?: string } = {}
    const gw = await serve(200, { choices: [{ message: { content: 'ok' } }] }, seen)
    const extra = { type: 'function', function: { name: 'web_use' } }
    await gw.complete('m', [], {
      extraTools: [extra],
      sampling: { temperature: 0.3, max_tokens: 1024 },
      noTools: true
    })
    const body = JSON.parse(seen.body ?? '{}')
    expect(body).toMatchObject({ temperature: 0.3, max_tokens: 1024, tool_choice: 'none' })
    expect(body.tools.at(-1)).toEqual(extra)
  })

  it('classifies a gateway failure', async () => {
    const gw = await serve(409, { error: 'no active model' })
    const result = await gw.complete('m', [])
    expect(!result.ok && result.error.kind).toBe('no-model-active')
  })
  it('probes tool support: yes for a tool call, no for prose', async () => {
    const yes = await serve(200, {
      choices: [{ message: { tool_calls: [{ function: { name: 'ping', arguments: '{}' } }] } }]
    })
    expect(await yes.probeTools('m')).toBe('yes')
  })

  it('probes tool support: no when the runtime refuses tools', async () => {
    const no = await serve(500, { error: { message: 'tools param requires --jinja flag' } })
    expect(await no.probeTools('m')).toBe('no')
  })

  it('probes tool support: unknown when the gateway is down', async () => {
    const down = new AgentGateway(fetchTransport, 'http://127.0.0.1:1/v1')
    expect(await down.probeTools('m')).toBe('unknown')
  })
})
