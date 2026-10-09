// One-time microphone grant for the side panel. No logic; excluded from coverage.

const statusLine = document.getElementById('status')
document.getElementById('allow')?.addEventListener('click', () => {
  void navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((stream) => {
      stream.getTracks().forEach((t) => t.stop())
      if (statusLine) {
        statusLine.textContent = 'Done. Close this tab and use the mic in the side panel.'
      }
    })
    .catch(() => {
      if (statusLine) {
        statusLine.textContent =
          'Access was blocked. Allow the microphone from the icon in the address bar, then retry.'
      }
    })
})
export {}
