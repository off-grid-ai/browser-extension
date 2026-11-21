// The public-suffix lookups origin.ts needs. The worker and the extension pages bundle tldts
// directly. The content script's build swaps this file for ../../content/psl-lazy.ts
// (vite.content.config.ts): its list is 114 KB, too big to parse in every frame of every page
// for a fill that rarely happens there.

export { getDomain, parse } from 'tldts'
