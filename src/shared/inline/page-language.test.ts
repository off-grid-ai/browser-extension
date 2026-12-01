// The in-page vault and Scribe read their words when they draw, so a page in Hindi shows Hindi: the menu,
// the save question with its name and site, the fill refusals and Scribe's badge. Real Hindi catalog.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setCatalog, type Strings } from '@offgrid/i18n'
import hindi from '@offgrid/i18n/catalogs/hi/extension.json'
import { noticeActionLabel, saveOfferText, SUGGEST_COPY } from './view-model'
import { fillRefusalText } from '../vault/copy'
import { gateNotice } from '../vault/gate'
import { SCRIBE_COPY } from '../writing/copy'

beforeEach(() => setCatalog('hi', hindi as Strings))
afterEach(() => setCatalog('en', null))

describe('in-page words in the extension language', () => {
  it('the in-field menu', () => {
    expect(SUGGEST_COPY.heading).toBe('सुझाया गया मज़बूत पासवर्ड')
    expect(SUGGEST_COPY.fill).toBe('भरें')
    expect(noticeActionLabel('open-panel')).toBe('वॉल्ट खोलें')
  })

  it('the save question puts the name and site where Hindi puts them', () => {
    expect(saveOfferText({ site: 'example.com', username: 'ana' })).toBe(
      'example.com पर ana का यह पासवर्ड अपने Off Grid AI वॉल्ट में सेव करें?'
    )
  })

  it('refusals and the locked vault', () => {
    expect(fillRefusalText('insecure_page')).toBe('नहीं भरा गया: यह पेज HTTPS नहीं है।')
    expect(gateNotice('locked')?.text).toBe('आपका Off Grid AI वॉल्ट लॉक है।')
  })

  it("Scribe's badge counts in Hindi", () => {
    expect(SCRIBE_COPY.badge(3)).toBe('लेखन में 3 गलतियाँ')
  })

  it('English comes back once the language is English again', () => {
    setCatalog('en', null)
    expect(SUGGEST_COPY.fill).toBe('Fill')
  })
})
