import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { launch, openPairedPanel as openPanel, send } from './fixtures/extension'

// Voice in, voice out, and image generation: each one round-trips through the worker to the
// stub gateway, which logs what it received.

test.describe('modalities', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('Create image generates a picture into the chat and keeps it on reopen', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await page.getByRole('button', { name: 'Add' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Create image' }).click()
    await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
      'placeholder',
      'Describe an image'
    )
    await send(page, 'a lighthouse at dusk')

    const image = page.getByRole('img', { name: 'Generated image' })
    await expect(image).toBeVisible()
    await expect(image).toHaveAttribute('src', /^data:image\/(jpeg|png);base64,/)
    await expect(page.getByRole('link', { name: 'Download image' })).toHaveCount(1)
    expect(gateway?.management.log.some((l) => l.startsWith('POST /v1/images/generations'))).toBe(
      true
    )
    await page.screenshot({ path: 'e2e/screenshots/chat-image.png' })

    await page.reload()
    await expect(page.getByRole('img', { name: 'Generated image' })).toBeVisible()
  })

  test('Read aloud asks the desktop voice for speech', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    // Read aloud lives in the answer's "..." menu, as on the desktop.
    await page.getByRole('button', { name: 'Message actions' }).last().click()
    await page.getByRole('menuitem', { name: 'Read aloud' }).click()
    // The stub's clip is a fraction of a second, so "Stop" may already be gone by the time the
    // menu reopens on a fast machine. What matters is the request the desktop received.
    const speech = () => gateway?.management.log.find((l) => l.startsWith('audio.speak')) ?? ''
    await expect.poll(speech).toContain('"text":"Hello from the stub"')
    await page.screenshot({ path: 'e2e/screenshots/chat-read-aloud.png' })
  })

  test('Voice input records, transcribes on the desktop, and fills the composer', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await page.getByRole('button', { name: 'Voice input' }).click()
    const stop = page.getByRole('button', { name: 'Stop recording' })
    await expect(stop).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
      'placeholder',
      'Listening...'
    )
    await page.screenshot({ path: 'e2e/screenshots/chat-recording.png' })
    await page.waitForTimeout(600)
    await stop.click()

    await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('what is on this page')
    const upload = gateway?.management.log.find((l) => l.startsWith('audio.transcribe'))
    expect(upload).toBeTruthy()
  })
})

test.describe('capabilities from the gateway', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('a text-only desktop says what each media control needs and keeps Desktop Agent available', async () => {
    ;({ context, gateway } = await launch('chat-only'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    // No transcription model: the mic stays and says what it needs. No speech model: no read aloud.
    await expect(page.getByRole('button', { name: 'Voice input', exact: true })).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Voice input. Needs a transcription model.' })
    ).toBeVisible()
    await page.getByRole('button', { name: 'Message actions' }).last().click()
    await expect(page.getByRole('menuitem', { name: 'Read aloud' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Close menu' }).click()

    await page.getByRole('button', { name: 'Add' }).click()
    await expect(
      page.getByRole('menuitem', { name: /Create image\s*Needs an image model\./ })
    ).toBeVisible()
    // Desktop owns tool selection. The browser does not disable its agent from a local probe.
    await expect(page.getByRole('menuitemcheckbox', { name: /Agent/ })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/capabilities-text-only.png' })

    // Choosing the unavailable image item takes the user to install one.
    await page.getByRole('menuitem', { name: /Create image/ }).click()
    await expect(page.getByRole('tab', { name: 'Image', selected: true })).toBeVisible()
  })

  test('a full desktop offers every control', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: 'Voice input' })).toBeVisible()
    await page.getByRole('button', { name: 'Add' }).click()
    await expect(page.getByRole('menuitemcheckbox', { name: 'Create image' })).toBeVisible()
    await expect(page.getByRole('menuitemcheckbox', { name: 'Agent' })).toBeVisible()
  })
  test('shows a thinking model reasoning, then the answer with a collapsed thought process', async () => {
    ;({ context, gateway } = await launch('thinking'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Say hello')

    await expect(page.getByText('Hello from the stub')).toBeVisible()
    const thought = page.getByRole('button', { name: /Thought process/ })
    await expect(thought).toBeVisible()
    await thought.click()
    const reasoning = page.getByText('The user wants a greeting. Keep it short.')
    await expect(reasoning).toBeVisible()
    // The whole thought reads in the chat's own scroll: no capped box with a scroll of its own,
    // which in a 400px panel showed a few lines at a time.
    const box = reasoning.locator('xpath=ancestor::div[contains(@class,"border-l-2")][1]')
    expect(await box.evaluate((el) => getComputedStyle(el).maxHeight)).toBe('none')
    expect(await box.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible')
    await page.screenshot({ path: 'e2e/screenshots/chat-thinking.png', animations: 'disabled' })
  })
})
