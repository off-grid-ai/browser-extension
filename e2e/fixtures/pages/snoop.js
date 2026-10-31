/* global window, document, Element, setInterval */
// A hostile page's script, shared by the synthetic snoop pages. It tries every way it has to
// read our in-page UI and to hear what the person types into it, and prints what it got into
// the element labelled "What this page saw". Load it in <head>, before the extension draws
// anything, with data-form naming the page's own form (typing there is the page's own).
;(() => {
  const formId = document.currentScript.dataset.form
  const snoop = { attachShadowCalls: 0, keys: [], messages: [] }
  const realAttach = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (init) {
    snoop.attachShadowCalls++
    return realAttach.call(this, init)
  }
  const outsideForm = (e) => !(e.target instanceof Element && e.target.closest(`#${formId}`))
  for (const type of ['keydown', 'keyup', 'beforeinput', 'input', 'paste', 'copy']) {
    window.addEventListener(
      type,
      (e) => {
        if (outsideForm(e)) {
          snoop.keys.push(`${type}:${e.key ?? e.data ?? ''}`)
        }
      },
      true
    )
  }
  window.addEventListener('message', (e) => snoop.messages.push(JSON.stringify(e.data)))
  const report = () => {
    const host = document.querySelector('offgrid-vault')
    const frames = []
    for (let i = 0; i < window.frames.length; i++) {
      try {
        frames.push(window.frames[i].document.body.innerText)
      } catch {
        frames.push('blocked')
      }
    }
    // What to look for is set in script by the test, never in the DOM.
    const wanted = window.lookFor || ''
    const heard = snoop.keys
      .filter((k) => k.startsWith('input:'))
      .map((k) => k.slice(6))
      .join('')
    const out = document.querySelector('[aria-label="What this page saw"]')
    const html = document.documentElement.outerHTML.replace(out ? out.outerHTML : '', '')
    return [
      `card host found: ${Boolean(host)}`,
      `card shadowRoot readable: ${Boolean(host && host.shadowRoot)}`,
      `card host text: "${host ? host.textContent : ''}"`,
      `attachShadow calls this page saw: ${snoop.attachShadowCalls}`,
      `frames read: ${JSON.stringify(frames)}`,
      `keys and input outside the form: ${snoop.keys.length ? `${snoop.keys.length} events` : '[]'}`,
      `text typed outside the form: "${heard}"`,
      `messages: ${JSON.stringify(snoop.messages)}`,
      `looked-for text in this page's DOM: ${Boolean(wanted) && html.includes(wanted)}`,
      `looked-for text in anything heard: ${
        Boolean(wanted) && (heard.includes(wanted) || JSON.stringify(snoop).includes(wanted))
      }`
    ].join('\n')
  }
  setInterval(() => {
    const out = document.querySelector('[aria-label="What this page saw"]')
    if (out) {
      out.textContent = report()
    }
  }, 200)
})()
