type HapticPattern = 'light' | 'medium' | 'selection' | 'place' | 'success' | 'warning'

const PATTERNS: Record<HapticPattern, number | number[]> = {
  light: 10,
  medium: 20,
  selection: 8,
  place: 30,
  success: [10, 50, 10],
  warning: [20, 40, 20],
}

// iOS Safari has no Vibration API. Toggling an <input switch> (iOS 17.4+) fires the system tick instead,
// and only from a user gesture, so it's a best-effort fallback.
let iosLabel: HTMLLabelElement | null = null

function iosTick() {
  if (!iosLabel) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    label.appendChild(input)
    label.setAttribute('aria-hidden', 'true')
    label.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none'
    document.body.appendChild(label)
    iosLabel = label
  }
  iosLabel.click()
}

export function haptic(pattern: HapticPattern = 'light') {
  if (typeof navigator === 'undefined') return
  if (navigator.vibrate) {
    navigator.vibrate(PATTERNS[pattern])
    return
  }
  if (typeof document === 'undefined') return
  const p = PATTERNS[pattern]
  if (typeof p === 'number') {
    iosTick()
    return
  }
  p.forEach((ms, i) => {
    // Even entries are pulses, odd ones the gaps between them.
    if (i % 2 === 0) window.setTimeout(iosTick, p.slice(0, i).reduce((a, b) => a + b, 0))
  })
}
