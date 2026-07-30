// Stub gateway for e2e. Speaks the real wire format (SSE frames, the [DONE] sentinel,
// the OpenAI /v1/models envelope) so the extension is exercised against the actual
// contract rather than a convenient fake.
//
// Scenarios exist so the failure paths are testable. A suite that only covers the happy
// path leaves the four messages a user is most likely to see completely unverified.

import { createServer, type Server } from 'node:http'

export type Scenario =
  | 'ok'
  | 'no-model' // gateway up, nothing activated
  | 'truncated' // stream cut before [DONE]
  | 'malformed' // one unparseable frame mid-stream
  | 'slow' // holds the stream open, so cancellation is observable
  | 'vision' // advertises a vision-capable model, so the screenshot control appears

export interface StubGateway {
  readonly port: number
  readonly url: string
  /**
   * Bodies of every /v1/chat/completions request received, in order.
   *
   * Lets a spec assert what was actually SENT, not just what was rendered. The
   * context-across-turns test needs exactly this: whether the second request carried the
   * first exchange is invisible from the UI.
   */
  chatBodies(): string[]
  close(): Promise<void>
}

const frame = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

export async function startStubGateway(
  scenario: Scenario = 'ok',
  port = 7878
): Promise<StubGateway> {
  const chatBodies: string[] = []

  const server: Server = createServer((req, res) => {
    if (req.url?.endsWith('/v1/models')) {
      if (scenario === 'no-model') {
        res.writeHead(409, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'no active model' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      // `kind` is a non-standard field the real gateway sets from llm.hasVision(). The
      // extension gates the screenshot control on it, so the stub must speak it too —
      // otherwise the vision path is untested against the actual contract.
      res.end(
        JSON.stringify({
          data: [
            {
              id: scenario === 'vision' ? 'stub-vision' : 'stub-model',
              owned_by: 'local',
              kind: scenario === 'vision' ? 'vision' : 'chat'
            }
          ]
        })
      )
      return
    }

    if (req.url?.endsWith('/v1/chat/completions')) {
      let raw = ''
      req.on('data', (chunk) => {
        raw += String(chunk)
      })
      req.on('end', () => {
        chatBodies.push(raw)
      })

      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })

      if (scenario === 'slow') {
        // First token, then hold the connection open indefinitely. Without this there is no
        // window in which the Stop button exists, so a cancel test would race the stream.
        //
        // Deliberately NO `req.on('close', ...)` teardown here. Recording the request body
        // above attaches a 'data' listener, which makes the request stream flow and complete
        // — so a req 'close' handler fires the instant the body ends, destroying the response
        // immediately and turning this scenario into the `truncated` one. The server socket
        // is cleaned up by close() in the spec's afterEach.
        res.write(frame('Working'))
        return
      }

      res.write(frame('Hello'))
      if (scenario === 'malformed') {
        res.write('data: {broken\n\n')
      }
      // Flush in the write callback before destroying. Calling res.destroy() straight
      // after write() discards the buffered bytes, so the client would see an empty
      // stream instead of the partial reply this scenario exists to produce.
      if (scenario === 'truncated') {
        res.write(frame(' from the stub'), () => {
          setTimeout(() => res.destroy(), 50)
        })
        return
      }
      res.write(frame(' from the stub'))
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }

    res.writeHead(404).end('Not Found')
  })

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))

  return {
    port,
    url: `http://127.0.0.1:${port}/v1`,
    chatBodies: () => [...chatBodies],
    close: () =>
      new Promise<void>((resolve) => {
        // closeAllConnections() before close(): the `slow` scenario deliberately leaves a
        // response open, and server.close() only stops accepting NEW connections — it waits
        // for existing ones. Without this the port stays bound past the test and the next
        // spec fails with EADDRINUSE, which reads as a flake rather than a leak.
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
}
