// Setting a form value the way a person typing does, so framework-controlled inputs
// (React, Vue) see the change. Shared by the agent and autofill: one definition.

export function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  text: string
): void {
  const proto = Object.getPrototypeOf(el) as object
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) {
    setter.call(el, text)
  } else {
    el.value = text
  }
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
