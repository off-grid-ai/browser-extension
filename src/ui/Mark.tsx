// The Off Grid AI mark: the same chip logo as the desktop app and the toolbar icon.
// Used by the panel.

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <img
      src="/icons/mark-128.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="select-none"
    />
  )
}
