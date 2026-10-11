import { expect, it } from 'vitest'
import { exclusive } from '../storage/lock'
import { runAddresses } from './run-addresses'
it('keeps a newer run when an old observer completes, and restores a rejected start', async () => {
  const values = new Map<string, unknown>()
  const addresses = runAddresses(
    {
      get: async (key) => ({ [key]: values.get(key) }),
      set: async (entries) => {
        for (const [key, value] of Object.entries(entries)) values.set(key, value)
      },
      remove: async (key) => {
        values.delete(key)
      }
    },
    exclusive()
  )
  expect(await addresses.set('chat', 'first')).toBeUndefined()
  await addresses.set('chat', 'second')
  await addresses.replace('chat', 'first')
  expect(await addresses.read('chat')).toBe('second')
  const previous = await addresses.set('chat', 'rejected')
  await addresses.replace('chat', 'rejected', previous)
  expect(await addresses.read('chat')).toBe('second')
  await addresses.replace('chat', 'second')
  expect(await addresses.read('chat')).toBeUndefined()
})
