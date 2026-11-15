// What a key does on an open issue card while focus stays in the field. Tab asks the card to
// accept (it morphs the struck word into the fix, then calls onAccept once); it never calls
// onAccept itself, so a keyboard accept looks the same as a press. Pure: tested without a page.

import type { IssueCardProps, ScribeKeyAction } from '@offgrid/operator-ui/scribe'

type CardKeys = Pick<IssueCardProps, 'issue' | 'onDismiss' | 'onPrevious' | 'onNext'>

export function issueKeyAct(
  action: ScribeKeyAction,
  props: CardKeys,
  requestAccept: () => void
): (() => void) | undefined {
  switch (action) {
    case 'accept':
      return props.issue.replacements[0] === undefined ? undefined : requestAccept
    case 'dismiss':
      return props.onDismiss
    case 'previous':
      return props.onPrevious
    case 'next':
      return props.onNext
  }
}
