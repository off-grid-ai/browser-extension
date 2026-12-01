// The public-suffix list for the content script, injected by the worker into one frame the first
// time a fill runs there (./psl-lazy.ts). Built as its own IIFE (vite.content.config.ts, PSL=1).
// It runs in the extension's isolated world, never the page's. A shell.

import { getDomain, parse } from 'tldts'
import { PSL_GLOBAL } from './psl-global'

const world = globalThis as unknown as Record<string, unknown>
world[PSL_GLOBAL] ??= { getDomain, parse }
