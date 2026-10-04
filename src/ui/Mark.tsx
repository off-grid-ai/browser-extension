// The Off Grid AI mark: the same chip logo as the desktop app and the toolbar icon.
// Shared by the popup and the panel.

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <img
      src="/icons/icon-128.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="select-none"
    />
  )
}
