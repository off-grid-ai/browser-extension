// Tells Desktop when a call is live in this browser, so it can record the meeting on its own.
// A shell: the rules live in shared/meeting/live-call.ts. Only the platform is sent, and only
// to the paired Desktop; it sees no address and no title. Without access to the call's site the
// browser shows no address, so nothing is reported.

import browser from 'webextension-polyfill'
import { createCallWatch, type MeetingPlatform } from '@shared/meeting/live-call'
import { desktop } from './desktop'

const ALARM = 'offgrid-meeting-watch'

const watch = createCallWatch()
/** What Desktop last heard; undefined until it has heard anything. */
let told: MeetingPlatform | null | undefined
let looking = false

async function look(): Promise<void> {
  if (looking) {
    return
  }
  looking = true
  try {
    const tabs = await browser.tabs.query({})
    const live = watch.live(
      tabs.flatMap((tab) =>
        tab.id === undefined
          ? []
          : [{ id: tab.id, url: tab.url ?? '', audible: tab.audible === true }]
      ),
      Date.now()
    )
    // A live call is repeated every minute, so Desktop knows it still is.
    if (live === told && live === null) {
      return
    }
    if (await desktop.reportMeeting(live)) {
      told = live
    }
  } catch {
    // Desktop away or not paired: the next look tries again.
  } finally {
    looking = false
  }
}

export function registerMeetingWatch(): void {
  browser.tabs.onUpdated.addListener((_tabId, change) => {
    if (change.audible !== undefined || change.url !== undefined) {
      void look()
    }
  })
  browser.tabs.onRemoved.addListener(() => void look())
  void browser.alarms.create(ALARM, { periodInMinutes: 1 })
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) {
      void look()
    }
  })
  void look()
}
