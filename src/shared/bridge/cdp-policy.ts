// Explicit page-driving commands used by Playwright's Chromium implementation and the
// Desktop relay. No domain wildcards: new commands require a permission review here.
export const CDP_ALLOWED_METHODS = [
  'Page.enable',
  'Page.getFrameTree',
  'Page.createIsolatedWorld',
  'Page.setLifecycleEventsEnabled',
  'Page.addScriptToEvaluateOnNewDocument',
  'Page.removeScriptToEvaluateOnNewDocument',
  'Page.navigate',
  'Page.reload',
  'Page.getNavigationHistory',
  'Page.bringToFront',
  'Page.getLayoutMetrics',
  'Page.captureScreenshot',
  'Page.printToPDF',
  'Page.handleJavaScriptDialog',
  'Page.setInterceptFileChooserDialog',
  'Runtime.enable',
  'Runtime.evaluate',
  'Runtime.callFunctionOn',
  'Runtime.getProperties',
  'Runtime.releaseObject',
  'Runtime.runIfWaitingForDebugger',
  'Runtime.addBinding',
  'DOM.enable',
  'DOM.disable',
  'DOM.getDocument',
  'DOM.describeNode',
  'DOM.getFrameOwner',
  'DOM.getBoxModel',
  'DOM.getContentQuads',
  'DOM.resolveNode',
  'DOM.scrollIntoViewIfNeeded',
  'DOM.setFileInputFiles',
  'Input.dispatchKeyEvent',
  'Input.dispatchMouseEvent',
  'Input.dispatchTouchEvent',
  'Input.insertText',
  'Input.dispatchDragEvent',
  'Input.setInterceptDrags',
  'Emulation.setDeviceMetricsOverride',
  'Emulation.setFocusEmulationEnabled',
  'Emulation.setTouchEmulationEnabled',
  'Emulation.setScriptExecutionDisabled',
  'Emulation.setDefaultBackgroundColorOverride',
  'Emulation.setEmulatedMedia',
  'Emulation.setUserAgentOverride',
  'Emulation.setLocaleOverride',
  'Emulation.setTimezoneOverride',
  'Emulation.setGeolocationOverride',
  'Accessibility.queryAXTree',
  'Log.enable',
  'Target.getTargetInfo',
  'Target.setAutoAttach',
  'Target.attachToTarget',
  'Target.detachFromTarget',
  'Network.enable',
  'Network.emulateNetworkConditions',
  'Network.setCacheDisabled',
  'Network.setExtraHTTPHeaders',
  'Network.getResponseBody',
  'Fetch.enable',
  'Fetch.disable',
  'Fetch.continueRequest',
  'Fetch.continueWithAuth',
  'Fetch.fulfillRequest',
  'Fetch.failRequest'
] as const

const allowedMethods: ReadonlySet<string> = new Set(CDP_ALLOWED_METHODS)

// The existing web-pages-only rule, shared by tab, page-tool and CDP navigation.
const HTTP_URL = /^https?:\/\//

export function isWebPageUrl(url: unknown): url is string {
  return typeof url === 'string' && HTTP_URL.test(url)
}

/** Refusals use the socket protocol's error code, without page content or params. */
export function assertCdpAllowed(method: string, params: Record<string, unknown>): void {
  // History entry IDs do not establish their destination. Refuse rather than trust a
  // Desktop-supplied URL or fetch mutable history outside this pure policy.
  // Target.createTarget is also absent: tabs must use the fenced tab.create operation.
  if (!allowedMethods.has(method)) {
    throw new Error('not_allowed')
  }
  if (method === 'Page.navigate' && !isWebPageUrl(params.url)) {
    throw new Error('not_allowed')
  }
}
