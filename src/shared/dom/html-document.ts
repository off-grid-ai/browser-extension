// Whether this document can host the extension's page UI (the in-field vault, the agent's
// pointer). An SVG or XML file opened in a tab is not an HTML document: createElement there
// makes elements with no namespace, and attachShadow on them throws NotSupportedError.

const XHTML = 'http://www.w3.org/1999/xhtml'

/** True when `doc.createElement` makes HTML elements: an HTML page, or XHTML. */
export function makesHtmlElements(doc: Document): boolean {
  return doc.createElement('div').namespaceURI === XHTML
}
