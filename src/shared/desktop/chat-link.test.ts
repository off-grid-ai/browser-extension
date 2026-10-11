import { expect, it } from 'vitest'
import { chatLink } from './chat-link'
import { DesktopRequestError } from './link'
import { ERROR_COPY, Unauthorized, GENERIC_DESKTOP_ERROR } from './desktop-errors'

it.each(['startChat', 'readChat', 'stopChat', 'controlChat', 'guideChat'] as const)(
  'maps request errors in %s and keeps the code',
  async (method) => {
    const link = chatLink(async () => {
      throw new DesktopRequestError('run_not_found')
    })
    const call = () => {
      if (method === 'startChat')
        return link.startChat({
          runId: 'run',
          conversationId: 'chat',
          prompt: 'Hello',
          mode: 'chat'
        })
      if (method === 'readChat') return link.readChat('run', 0)
      if (method === 'controlChat') return link.controlChat('run', 'pause')
      if (method === 'guideChat') return link.guideChat('run', 'Hello')
      return link.stopChat('run')
    }
    await expect(call()).rejects.toMatchObject({
      code: 'run_not_found',
      message: ERROR_COPY.run_not_found
    })
  }
)

it('keeps the pairing rejection type and copy', async () => {
  const link = chatLink(async () => {
    throw new Unauthorized()
  })
  await expect(link.readChat('run', 0)).rejects.toBeInstanceOf(Unauthorized)
  await expect(link.readChat('run', 0)).rejects.toThrow(ERROR_COPY.unauthorized)
})

it('hides an empty or unknown transport error', async () => {
  const link = chatLink(async () => {
    throw new Error('')
  })
  await expect(link.readChat('run', 0)).rejects.toThrow(GENERIC_DESKTOP_ERROR)
})
