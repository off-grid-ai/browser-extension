import { describe, expect, it } from 'vitest'
import {
  MIN_FIELD_SIZE_PX,
  canFill,
  canFillField,
  fieldCoverage,
  fieldEditable,
  fieldVisibility,
  formActionVerdict,
  frameVerdict,
  isPaymentFrame,
  isCentreInViewport,
  onceVerdict,
  oneShot,
  secureVerdict,
  siteVerdict,
  triggerVerdict,
  trustedVerdict,
  type FieldSnapshot,
  type FillAttempt,
  type FillTrigger
} from './safety'

const visible: FieldSnapshot = {
  rect: { x: 100, y: 100, width: 200, height: 32 },
  viewport: { width: 1280, height: 800 },
  display: 'block',
  visibility: 'visible',
  effectiveOpacity: 1,
  elementAtCentreIsSelf: true,
  disabled: false,
  readOnly: false
}

const attempt: FillAttempt = {
  trigger: 'user-action',
  isTrusted: true,
  topUrl: 'https://example.com/login',
  frameUrl: 'https://example.com/login',
  formAction: 'https://example.com/session',
  alreadyFilled: false,
  fields: [visible, { ...visible, rect: { ...visible.rect, y: 150 } }]
}

const field = (over: Partial<FieldSnapshot>): FieldSnapshot => ({ ...visible, ...over })
const reason = (v: { ok: boolean; reason?: string }): string | undefined =>
  v.ok ? undefined : v.reason

describe('the happy path', () => {
  it('a visible, uncovered field on an https same-origin form, user-triggered, fills', () => {
    expect(canFill(attempt)).toEqual({ ok: true })
  })
  it('a field with no form action fills', () => {
    expect(canFill({ ...attempt, formAction: null })).toEqual({ ok: true })
  })
})

describe('§5 rule 2: never fill an invisible field (clickjacking variants)', () => {
  it('display:none hidden field is refused', () => {
    expect(reason(fieldVisibility(field({ display: 'none' })))).toBe('field_display_none')
  })

  it('visibility:hidden field is refused', () => {
    expect(reason(fieldVisibility(field({ visibility: 'hidden' })))).toBe('field_visibility_hidden')
  })

  it('visibility:collapse field is refused', () => {
    expect(reason(fieldVisibility(field({ visibility: 'collapse' })))).toBe(
      'field_visibility_hidden'
    )
  })

  it('opacity:0 field is refused', () => {
    expect(reason(fieldVisibility(field({ effectiveOpacity: 0 })))).toBe('field_transparent')
  })

  it('opacity exactly 0.5 is refused (must be strictly above)', () => {
    expect(reason(fieldVisibility(field({ effectiveOpacity: 0.5 })))).toBe('field_transparent')
  })

  it('opacity 0.51 passes', () => {
    expect(fieldVisibility(field({ effectiveOpacity: 0.51 }))).toEqual({ ok: true })
  })

  it('transparent ancestor (effective opacity) is refused', () => {
    // 0.6 * 0.6 = 0.36: each layer looks fine, the product does not.
    expect(reason(fieldVisibility(field({ effectiveOpacity: 0.36 })))).toBe('field_transparent')
  })

  it('NaN opacity fails closed', () => {
    expect(reason(fieldVisibility(field({ effectiveOpacity: Number.NaN })))).toBe(
      'field_transparent'
    )
  })

  it('zero-size field is refused', () => {
    expect(reason(fieldVisibility(field({ rect: { x: 10, y: 10, width: 0, height: 0 } })))).toBe(
      'field_zero_size'
    )
  })

  it('zero-height field is refused', () => {
    expect(reason(fieldVisibility(field({ rect: { x: 10, y: 10, width: 200, height: 0 } })))).toBe(
      'field_zero_size'
    )
  })

  it('1x1 px field is refused', () => {
    expect(reason(fieldVisibility(field({ rect: { x: 10, y: 10, width: 1, height: 1 } })))).toBe(
      'field_too_small'
    )
  })

  it('field just at the minimum size passes', () => {
    const r = { x: 10, y: 10, width: MIN_FIELD_SIZE_PX, height: MIN_FIELD_SIZE_PX }
    expect(fieldVisibility(field({ rect: r }))).toEqual({ ok: true })
  })

  it('off-screen field (negative coordinates) is refused', () => {
    expect(
      reason(fieldVisibility(field({ rect: { x: -9999, y: -9999, width: 200, height: 30 } })))
    ).toBe('field_outside_viewport')
  })

  it('field below the fold is refused', () => {
    expect(
      reason(fieldVisibility(field({ rect: { x: 10, y: 900, width: 200, height: 30 } })))
    ).toBe('field_outside_viewport')
  })

  it('field to the right of the viewport is refused', () => {
    expect(
      reason(fieldVisibility(field({ rect: { x: 1300, y: 10, width: 200, height: 30 } })))
    ).toBe('field_outside_viewport')
  })

  it('isCentreInViewport uses the centre, so a partly scrolled field with its centre visible passes', () => {
    expect(isCentreInViewport(field({ rect: { x: -50, y: 10, width: 200, height: 30 } }))).toBe(
      true
    )
  })

  it('overlaid decoy (fake CAPTCHA over the field) is refused', () => {
    expect(reason(fieldCoverage(field({ elementAtCentreIsSelf: false })))).toBe('field_covered')
  })

  it('disabled or read-only field is refused', () => {
    expect(reason(fieldEditable(field({ disabled: true })))).toBe('field_disabled')
    expect(reason(fieldEditable(field({ readOnly: true })))).toBe('field_disabled')
  })

  it('canFillField reports the first failing check', () => {
    expect(reason(canFillField(field({ display: 'none', elementAtCentreIsSelf: false })))).toBe(
      'field_display_none'
    )
    expect(reason(canFillField(field({ elementAtCentreIsSelf: false, disabled: true })))).toBe(
      'field_covered'
    )
    expect(canFillField(visible)).toEqual({ ok: true })
  })

  it('one hidden field among visible ones refuses the whole fill', () => {
    const v = canFill({ ...attempt, fields: [visible, field({ effectiveOpacity: 0 })] })
    expect(reason(v)).toBe('field_transparent')
  })

  it('an overlaid field refuses the whole fill', () => {
    const v = canFill({ ...attempt, fields: [field({ elementAtCentreIsSelf: false })] })
    expect(reason(v)).toBe('field_covered')
  })

  it('no fields at all is refused', () => {
    expect(reason(canFill({ ...attempt, fields: [] }))).toBe('no_fields')
  })
})

describe('§5 rule 3: require a trusted event', () => {
  it('synthetic click (isTrusted false) is refused', () => {
    expect(reason(trustedVerdict(false))).toBe('untrusted_event')
    expect(reason(canFill({ ...attempt, isTrusted: false }))).toBe('untrusted_event')
  })
  it('a truthy non-boolean is not trusted', () => {
    expect(reason(trustedVerdict(1 as unknown as boolean))).toBe('untrusted_event')
  })
})

describe('§5 rule 4: never fill cross-origin iframes', () => {
  it('same-origin frame passes', () => {
    expect(frameVerdict('https://example.com/', 'https://example.com/frame')).toEqual({ ok: true })
  })
  it('same eTLD+1 frame passes', () => {
    expect(frameVerdict('https://www.example.com/', 'https://auth.example.com/')).toEqual({
      ok: true
    })
  })
  it('cross-site iframe is refused', () => {
    expect(reason(frameVerdict('https://example.com/', 'https://evil.com/'))).toBe(
      'cross_origin_frame'
    )
    expect(
      reason(canFill({ ...attempt, frameUrl: 'https://evil.com/frame', formAction: null }))
    ).toBe('cross_origin_frame')
  })
  it('sibling github.io frame is cross-site', () => {
    expect(reason(frameVerdict('https://a.github.io/', 'https://b.github.io/'))).toBe(
      'cross_origin_frame'
    )
  })
})

describe('§5 rule 5: never fill into a cross-origin form action', () => {
  const page = 'https://bank.com/login'
  it('same-origin and relative-resolved actions pass', () => {
    expect(formActionVerdict(page, 'https://bank.com/session')).toEqual({ ok: true })
  })
  it('same-site action (SSO subdomain) passes', () => {
    expect(formActionVerdict(page, 'https://auth.bank.com/post')).toEqual({ ok: true })
  })
  it('no action, empty action, javascript: and # do not navigate and pass', () => {
    for (const a of [null, '', '   ', 'javascript:void(0)', '#', 'about:blank']) {
      expect(formActionVerdict(page, a)).toEqual({ ok: true })
    }
  })
  it('bank.com form posting to evil.com is refused', () => {
    expect(reason(formActionVerdict(page, 'https://evil.com/steal'))).toBe(
      'cross_origin_form_action'
    )
    expect(reason(canFill({ ...attempt, formAction: 'https://evil.com/steal' }))).toBe(
      'cross_origin_form_action'
    )
  })
  it('https page posting over http (downgrade) is refused', () => {
    expect(reason(formActionVerdict(page, 'http://bank.com/session'))).toBe(
      'cross_origin_form_action'
    )
  })
  it('data:, mailto: and unparseable actions are refused', () => {
    for (const a of ['data:text/html,x', 'mailto:a@evil.com', 'https://']) {
      expect(reason(formActionVerdict(page, a))).toBe('cross_origin_form_action')
    }
  })
  it('localhost page posting to itself over http passes', () => {
    expect(formActionVerdict('http://localhost:3000/', 'http://localhost:3000/login')).toEqual({
      ok: true
    })
  })
})

describe('§5 rule 6: https only (localhost allowed)', () => {
  it('http page is refused', () => {
    expect(reason(secureVerdict('http://example.com/', 'http://example.com/'))).toBe(
      'insecure_page'
    )
    expect(
      reason(
        canFill({
          ...attempt,
          topUrl: 'http://example.com/',
          frameUrl: 'http://example.com/',
          formAction: null
        })
      )
    ).toBe('insecure_page')
  })
  it('https top with an http frame is refused', () => {
    expect(reason(secureVerdict('https://example.com/', 'http://example.com/'))).toBe(
      'insecure_page'
    )
  })
  it('localhost over http passes', () => {
    expect(secureVerdict('http://localhost:5173/', 'http://localhost:5173/')).toEqual({ ok: true })
  })
  it('file: and data: pages are refused', () => {
    expect(reason(secureVerdict('file:///x.html', 'file:///x.html'))).toBe('insecure_page')
    expect(reason(secureVerdict('data:text/html,x', 'data:text/html,x'))).toBe('insecure_page')
  })
})

describe('§5 rule 7: never autofill on page load', () => {
  it.each<FillTrigger>(['page-load', 'dom-mutation', 'focus', 'timer'])('%s is refused', (t) => {
    expect(reason(triggerVerdict(t))).toBe('not_user_initiated')
    expect(reason(canFill({ ...attempt, trigger: t }))).toBe('not_user_initiated')
  })
  it('page load is refused even with a trusted event and perfect fields', () => {
    expect(reason(canFill({ ...attempt, trigger: 'page-load', isTrusted: true }))).toBe(
      'not_user_initiated'
    )
  })
})

describe('§5 rule 8: fill one field set, once', () => {
  it('a second fill with the same credential is refused', () => {
    expect(reason(onceVerdict(true))).toBe('already_filled')
    expect(reason(canFill({ ...attempt, alreadyFilled: true }))).toBe('already_filled')
  })

  it('oneShot yields the value once, then null', () => {
    const cred = oneShot({ username: 'u', password: 'p' })
    expect(cred.spent).toBe(false)
    expect(cred.take()).toEqual({ username: 'u', password: 'p' })
    expect(cred.spent).toBe(true)
    expect(cred.take()).toBeNull()
  })

  it('oneShot discard drops the value unused', () => {
    const cred = oneShot('secret')
    cred.discard()
    expect(cred.spent).toBe(true)
    expect(cred.take()).toBeNull()
  })
})

describe('rule ordering', () => {
  it('reports the trigger before anything else', () => {
    const everythingWrong: FillAttempt = {
      trigger: 'page-load',
      isTrusted: false,
      topUrl: 'http://evil.com',
      frameUrl: 'https://other.com',
      formAction: 'https://third.com',
      alreadyFilled: true,
      fields: [field({ display: 'none' })]
    }
    expect(reason(canFill(everythingWrong))).toBe('not_user_initiated')
  })
})

describe('a saved credential goes only to the site it was released for', () => {
  it('fills the origin it was released for', () => {
    expect(canFill({ ...attempt, revealedFor: 'https://example.com' })).toEqual({ ok: true })
  })
  it('refuses a page that changed site while the desktop answered', () => {
    // Review finding: site A's password, asked for on A, landed on B after a tab switch.
    expect(reason(canFill({ ...attempt, revealedFor: 'https://bank.test' }))).toBe('wrong_site')
  })
  it('refuses a sibling subdomain: the match is the exact origin', () => {
    expect(reason(siteVerdict('https://evil.example.com/x', 'https://example.com'))).toBe(
      'wrong_site'
    )
  })
})

describe("a card goes into its card processor's frame", () => {
  const shop = 'https://shop.example.com'
  const stripe = {
    ...attempt,
    topUrl: `${shop}/checkout`,
    frameUrl: 'https://js.stripe.com/v3/elements-inner-card.html',
    formAction: null,
    revealedFor: shop
  }

  it("fills a card into Stripe's frame on the page it was released for", () => {
    expect(canFill({ ...stripe, itemKind: 'card' })).toEqual({ ok: true })
  })

  it('still refuses a login or an address in that frame', () => {
    expect(reason(canFill({ ...stripe, itemKind: 'login' }))).toBe('cross_origin_frame')
    expect(reason(canFill({ ...stripe, itemKind: 'identity' }))).toBe('cross_origin_frame')
  })

  it('refuses a card in a frame of any other site', () => {
    expect(
      reason(canFill({ ...stripe, itemKind: 'card', frameUrl: 'https://evil.com/card' }))
    ).toBe('cross_origin_frame')
  })

  it('refuses a card when the page on top is no longer the one it was released for', () => {
    expect(
      reason(canFill({ ...stripe, itemKind: 'card', topUrl: 'https://other.example.org/pay' }))
    ).toBe('wrong_site')
  })

  it('knows the processors by their https host only', () => {
    expect(isPaymentFrame('https://js.stripe.com/v3/')).toBe(true)
    expect(
      isPaymentFrame('https://assets.braintreegateway.com/web/3/html/hosted-fields-frame.min.html')
    ).toBe(true)
    expect(
      isPaymentFrame('https://checkoutshopper-live-us.adyen.com/checkoutshopper/securedfields/')
    ).toBe(true)
    expect(isPaymentFrame('https://web.squarecdn.com/1.0/card.html')).toBe(true)
    expect(isPaymentFrame('http://js.stripe.com/v3/')).toBe(false)
    expect(isPaymentFrame('https://js.stripe.com.evil.com/')).toBe(false)
    expect(isPaymentFrame('https://stripe.com/')).toBe(false)
  })
})
