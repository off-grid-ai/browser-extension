// The suggestion card's styles, alone: frames that need only these (the Scribe access card) do
// not load the card views beside them.
export const SUGGEST_CSS = `
.suggest { padding: var(--og-space-sm) var(--og-space-md); display: grid; gap: var(--og-space-sm); }
.pw { font-size: var(--og-type-body-size); word-break: break-all; user-select: all; padding: var(--og-space-sm); border-radius: 6px;
  background: var(--og-surface); letter-spacing: .02em; }
.btns { display: flex; gap: var(--og-space-xs); flex-wrap: wrap; }
.btn { border: 1px solid rgb(var(--og-rgb-text) / .16); border-radius: 6px; background: none; color: inherit;
  padding: var(--og-space-xs) var(--og-space-sm); font: inherit; cursor: pointer; }
.btn:hover { background: rgb(var(--og-rgb-primary) / .1); }
.btn.primary { background: var(--og-primary); border-color: var(--og-primary); color: var(--og-background); }
.btn.primary:hover { background: var(--og-primary-dark); }
.link { display: block; width: 100%; border: 0; border-top: 1px solid var(--og-border);
  background: none; color: inherit; font: inherit; text-align: left; padding: var(--og-space-sm) var(--og-space-md);
  cursor: pointer; }
.link:hover { background: rgb(var(--og-rgb-primary) / .1); }
.opts { display: grid; gap: var(--og-space-xs); padding: 0 var(--og-space-md) var(--og-space-sm); }
.optrow { display: flex; align-items: center; justify-content: space-between; gap: var(--og-space-sm); }
.opt[aria-pressed="true"] { background: rgb(var(--og-rgb-primary) / .16); border-color: var(--og-primary); color: var(--og-primary-dark); }
.note { color: var(--og-text-secondary); font-size: var(--og-type-h3-size); }
.note:empty { display: none; }
.field { display: grid; gap: var(--og-space-xs); }
.fieldlabel { font-size: var(--og-type-label-size); text-transform: uppercase; letter-spacing: .04em; color: var(--og-text-secondary); }
.fieldline { display: flex; gap: var(--og-space-xs); }
.fieldinput { flex: 1; min-width: 0; box-sizing: border-box; border: 1px solid rgb(var(--og-rgb-text) / .18);
  border-radius: 6px; padding: var(--og-space-xs) var(--og-space-sm); font: inherit; color: inherit; background: transparent; }
.fieldinput:focus-visible { outline: 2px solid var(--og-primary); outline-offset: -1px; }
.offerframe { position: fixed; top: var(--og-space-md); right: var(--og-space-md); width: 320px; height: 0; border: 0;
  border-radius: 10px; box-shadow: var(--og-shadow-sm); pointer-events: auto;
  background: transparent; color-scheme: normal; }
/* The card itself, drawn inside its own frame (src/offer); the frame above places it. */
.offer { box-sizing: border-box; border-radius: 10px; border: 1px solid var(--og-border-light);
  background: var(--og-background); color: var(--og-text); padding: var(--og-space-md);
  display: grid; gap: var(--og-space-sm); animation: rise 160ms cubic-bezier(.22,1,.36,1); }
.btn:focus-visible, .link:focus-visible, .close:focus-visible, .row:focus-visible,
.action:focus-visible { outline: 2px solid var(--og-primary); outline-offset: -2px; }
`
