// The composer: context toggles, the input, and send/stop.
//
// Split out of Panel.tsx because Panel tripped the 250-line cap. That cap is a design signal,
// not an obstacle — the composer is a self-contained control with its own props, and pulling
// it out is the fix the rule was asking for. Raising the limit would have been the wrong move.
//
// Presentational only: it owns no state and makes no decisions. Everything it renders is
// driven by props, so all the behaviour stays testable in chat-state.ts and the shared modules.

export interface ComposerProps {
  readonly draft: string
  readonly onDraftChange: (value: string) => void
  readonly onSubmit: () => void
  readonly busy: boolean
  readonly onCancel: () => void
  readonly canSend: boolean
  readonly usePage: boolean
  readonly onUsePageChange: (value: boolean) => void
  /**
   * Whether to offer screenshot attachment.
   *
   * Permissive by design — see mayAcceptImages in shared/gateway/client.ts. The gateway
   * under-reports vision, so this is false only for engines that cannot chat at all.
   */
  readonly canAttachImage: boolean
  readonly hasPendingImage: boolean
  readonly onAttachImage: () => void
  readonly onRemoveImage: () => void
  /** Suppresses the "no screenshot" hint before the model list has loaded. */
  readonly modelsLoaded: boolean
}

export function Composer(props: ComposerProps) {
  return (
    <footer className="border-t border-border p-2.5">
      <div className="mb-2 flex items-center gap-3 text-label uppercase tracking-wider text-text-muted">
        <label className="flex cursor-pointer items-center gap-1.5 hover:text-text-secondary">
          <input
            type="checkbox"
            checked={props.usePage}
            onChange={(e) => props.onUsePageChange(e.target.checked)}
            className="accent-primary"
          />
          Use page
        </label>

        {props.canAttachImage ? (
          <>
            <button
              type="button"
              onClick={props.onAttachImage}
              className="uppercase tracking-wider hover:text-primary"
            >
              {props.hasPendingImage ? 'Screenshot ready' : 'Attach screenshot'}
            </button>
            {props.hasPendingImage && (
              <button
                type="button"
                aria-label="Remove screenshot"
                onClick={props.onRemoveImage}
                className="uppercase tracking-wider text-text-disabled hover:text-text-secondary"
              >
                Remove
              </button>
            )}
          </>
        ) : (
          props.modelsLoaded && (
            <span
              title="The active model cannot take a screenshot"
              className="uppercase tracking-wider text-text-disabled"
            >
              No screenshot
            </span>
          )
        )}
      </div>

      <div className="flex gap-2">
        <textarea
          aria-label="Message"
          rows={2}
          value={props.draft}
          onChange={(e) => props.onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter newlines — the convention every chat surface uses.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              props.onSubmit()
            }
          }}
          placeholder="Ask anything"
          className="flex-1 resize-none rounded-md border border-border bg-background px-2 py-1.5 text-h3 leading-relaxed text-text-secondary placeholder:text-text-disabled focus:border-border-light focus:outline-none"
        />
        {props.busy ? (
          <button
            type="button"
            onClick={props.onCancel}
            className="h-fit self-end rounded-md border border-border-light px-2.5 py-1 text-label uppercase tracking-wider text-text-secondary hover:border-primary hover:text-primary active:scale-95"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={props.onSubmit}
            disabled={!props.canSend}
            className="h-fit self-end rounded-md bg-primary px-2.5 py-1 text-label uppercase tracking-wider text-background hover:bg-primary-light active:scale-95 disabled:bg-surface-light disabled:text-text-disabled"
          >
            Send
          </button>
        )}
      </div>
    </footer>
  )
}
