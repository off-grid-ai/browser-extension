import { describe, expect, it } from 'vitest'
import { AUDIBLE_WINDOW_MS, callPlatform, createCallWatch } from './live-call'

describe('callPlatform', () => {
  it.each([
    ['https://meet.google.com/abc-defg-hij', 'meet'],
    ['https://meet.google.com/abc-defg-hij?authuser=1', 'meet'],
    ['https://teams.microsoft.com/l/meetup-join/19%3ameeting', 'teams'],
    ['https://teams.live.com/v2/#/call', 'teams'],
    ['https://us02web.zoom.us/wc/123456789/join', 'zoom'],
    ['https://zoom.us/j/123456789', 'zoom']
  ])('%s is a %s call', (url, platform) => {
    expect(callPlatform(url)).toBe(platform)
  })

  it.each([
    'https://meet.google.com/',
    'https://meet.google.com/landing',
    'https://zoom.us/pricing',
    'https://example.com/meet.google.com/abc-defg-hij',
    'http://meet.google.com/abc-defg-hij',
    'not a url'
  ])('%s is not a call', (url) => {
    expect(callPlatform(url)).toBeNull()
  })
})

describe('createCallWatch', () => {
  const meet = { id: 7, url: 'https://meet.google.com/abc-defg-hij', audible: false }

  it('a silent call page (lobby, "you left") is not a live call', () => {
    expect(createCallWatch().live([meet], 0)).toBeNull()
  })

  it('a call tab that makes sound is live, and stays live through a quiet stretch', () => {
    const watch = createCallWatch()
    expect(watch.live([{ ...meet, audible: true }], 0)).toBe('meet')
    expect(watch.live([meet], AUDIBLE_WINDOW_MS - 1)).toBe('meet')
  })

  it('ends after the quiet window, and when the tab closes or leaves the call', () => {
    const watch = createCallWatch()
    watch.live([{ ...meet, audible: true }], 0)
    expect(watch.live([meet], AUDIBLE_WINDOW_MS)).toBeNull()

    watch.live([{ ...meet, audible: true }], 0)
    expect(watch.live([], 1)).toBeNull()
    expect(watch.live([meet], 2)).toBeNull()

    watch.live([{ ...meet, audible: true }], 0)
    expect(watch.live([{ ...meet, url: 'https://meet.google.com/' }], 1)).toBeNull()
  })

  it('sound from another tab never makes a silent call page live', () => {
    const music = { id: 9, url: 'https://music.example.com/', audible: true }
    expect(createCallWatch().live([meet, music], 0)).toBeNull()
  })
})
