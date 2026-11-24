// The preview's root: the side panel in the language the translate editor (or ?lang=) asks for.
import { useEffect, useState } from 'react'
import { setCatalog, type Strings } from '@offgrid/i18n'
import { Panel } from '../sidepanel/Panel'

const params = new URLSearchParams(window.location.search)

interface CatalogMessage {
  type: 'offgrid-i18n'
  locale: string
  strings: Strings | null
}

const isCatalogMessage = (data: unknown): data is CatalogMessage =>
  typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'offgrid-i18n'

async function loadCatalog(code: string): Promise<Strings> {
  const read = async (file: string): Promise<Strings> => {
    const res = await fetch(`./catalogs/${code}/${file}.json`)
    return res.ok ? ((await res.json()) as Strings) : {}
  }
  const [common, extension] = await Promise.all([read('common'), read('extension')])
  return { ...common, ...extension }
}

/** Remounts the panel when the catalog changes, so every screen redraws in the new language. */
export function Preview(): React.JSX.Element {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const apply = (locale: string, strings: Strings | null): void => {
      setCatalog(locale, strings)
      document.documentElement.lang = locale
      setVersion((v) => v + 1)
    }
    const lang = params.get('lang')
    if (lang) {
      void loadCatalog(lang).then((strings) => apply(lang, strings))
    }
    const onMessage = (event: MessageEvent): void => {
      // The editor serves this preview from its own address, so only that origin may send a catalog.
      if (
        event.origin === window.location.origin &&
        event.source === window.parent &&
        isCatalogMessage(event.data)
      ) {
        apply(event.data.locale, event.data.strings)
      }
    }
    window.addEventListener('message', onMessage)
    window.parent.postMessage(
      { type: 'offgrid-i18n:ready', app: 'extension' },
      window.location.origin
    )
    return () => window.removeEventListener('message', onMessage)
  }, [])
  return <Panel key={version} />
}
