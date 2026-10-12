import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(path) ? [path] : []
  })
}

describe('production thin client guards', () => {
  it('uses random bytes only for bridge sealing and socket ids', () => {
    const allowed = new Set(['src/shared/bridge/protocol.ts', 'src/shared/bridge/socket.ts'])
    for (const path of sourceFiles('src')) {
      if (!allowed.has(path)) {
        expect(readFileSync(path, 'utf8'), path).not.toMatch(/getRandomValues/)
      }
    }
  })

  it('has no chat completions HTTP client or SSE parser in production', () => {
    for (const path of sourceFiles('src').filter((file) => !file.includes('.test.'))) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(
        /\/chat\/completions|consumeChunk|splitEvents/
      )
    }
  })
})
