// The in-field vault draws into a CLOSED shadow root, so neither the page nor Playwright's
// locators can see into it. The browser's accessibility tree can: this finds a control there
// by role and name over the DevTools protocol and clicks its centre with a real mouse, the
// way a person does. Test-only.

import { expect, type Frame, type Page } from '@playwright/test'

interface AXNode {
  readonly backendDOMNodeId?: number
  readonly ignored?: boolean
}

/** The centre of the first visible control with this role and accessible name, or null. */
export async function locateInShadow(
  page: Page,
  role: string,
  name: string
): Promise<{ x: number; y: number } | null> {
  const cdp = await page.context().newCDPSession(page)
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: { backendNodeId: number }
    }
    const { nodes } = (await cdp.send('Accessibility.queryAXTree', {
      backendNodeId: root.backendNodeId,
      accessibleName: name,
      role
    })) as { nodes: AXNode[] }
    for (const node of nodes) {
      if (node.ignored || node.backendDOMNodeId === undefined) {
        continue
      }
      try {
        const { model } = (await cdp.send('DOM.getBoxModel', {
          backendNodeId: node.backendDOMNodeId
        })) as { model: { content: number[] } }
        const [x1, y1, , , x3, y3] = model.content as [
          number,
          number,
          number,
          number,
          number,
          number
        ]
        return { x: (x1 + x3) / 2, y: (y1 + y3) / 2 }
      } catch {
        // Not rendered: try the next match.
      }
    }
    return null
  } finally {
    await cdp.detach()
  }
}

/** The accessible names of every control with this role, closed shadow roots included. */
export async function namesInShadow(page: Page, role: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page)
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: { backendNodeId: number }
    }
    const { nodes } = (await cdp.send('Accessibility.queryAXTree', {
      backendNodeId: root.backendNodeId,
      role
    })) as { nodes: (AXNode & { readonly name?: { readonly value?: string } })[] }
    return nodes.flatMap((node) => (node.ignored || !node.name?.value ? [] : [node.name.value]))
  } finally {
    await cdp.detach()
  }
}

export async function pressInShadow(page: Page, role: string, name: string): Promise<void> {
  const at = await locateInShadow(page, role, name)
  if (!at) {
    throw new Error(`no ${role} "${name}" in a closed shadow root`)
  }
  await page.mouse.click(at.x, at.y)
}

/**
 * The save offer card: our extension page framed inside the closed shadow root. Playwright
 * reaches into it as a frame, the way the browser draws it; the page itself cannot.
 */
export async function offerCard(page: Page): Promise<Frame> {
  let card: Frame | undefined
  await expect
    .poll(async () => {
      card = page.frames().find((f) => f.url().includes('/src/offer/index.html'))
      return card ? card.getByRole('button', { name: /^(Save|Update)$/ }).count() : 0
    })
    .toBe(1)
  return card as Frame
}

/**
 * The saved-logins picker: our extension page framed in the field's list. Resolves once it
 * shows its search box.
 */
export async function pickerFrame(page: Page, name = 'Search saved logins'): Promise<Frame> {
  let picker: Frame | undefined
  await expect
    .poll(async () => {
      picker = page.frames().find((f) => f.url().includes('/src/picker/index.html'))
      return picker ? picker.getByRole('combobox', { name }).count() : 0
    })
    .toBe(1)
  return picker as Frame
}
