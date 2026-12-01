// A new language remounts the panel (ui/LanguageRoot), which would drop the person back on the chat.
// Picking it marks this, so the panel opens again on Settings > General, where they were.

let back = false

export function returnToLanguageSetting(): void {
  back = true
}

/** Whether the panel should reopen on Settings > General. Read by both screens before `done`. */
export function returningToLanguageSetting(): boolean {
  return back
}

export function returnedToLanguageSetting(): void {
  back = false
}
