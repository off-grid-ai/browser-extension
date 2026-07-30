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

export interface StubGateway {
  readonly port: number
  readonly url: string
  close(): Promise<void>
}

const frame = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

export async function startStubGateway(
  scenario: Scenario = 'ok',
  port = 7878
): Promise<StubGateway> {
  const server: Server = createServer((req, res) => {
    if (req.url?.endsWith('/v1/models')) {
      if (scenario === 'no-model') {
        res.writeHead(409, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'no active model' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'stub-model', owned_by: 'local' }] }))
      return
    }

    if (req.url?.endsWith('/v1/chat/completions')) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })

      if (scenario === 'slow') {
        // First token, then hold the connection open indefinitely. Without this there is no
        // window in which the Stop button exists, so a cancel test would race the stream.
        res.write(frame('Working'))
        req.on('close', () => res.destroy())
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
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
