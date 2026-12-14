import { onBeforeUnmount, onMounted } from 'vue'

export interface LiveSyncOptions {
  /** Minimum gap (ms) before focus/visibility triggers an immediate refresh. */
  minFocusGapMs?: number
  /** Whether polling is enabled (checked before every tick). */
  enabled?: () => boolean
}

/**
 * Runs a silent background polling loop that:
 * - pauses automatically when the browser tab is hidden or offline
 * - prevents overlapping async ticks
 * - triggers an immediate refresh when the tab becomes visible, regains focus, or reconnects
 * - cleans up all timers and event listeners on component unmount
 */
export function useLiveSync(
  task: () => void | Promise<void>,
  intervalMs: number,
  options: LiveSyncOptions = {},
) {
  const minFocusGap = options.minFocusGapMs ?? Math.min(2000, Math.floor(intervalMs / 2))
  let timer: ReturnType<typeof setInterval> | undefined
  let running = false
  let lastRunAt = 0
  let disposed = false

  async function run(force = false) {
    if (disposed || running) return
    if (typeof document !== 'undefined' && document.hidden) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (options.enabled && !options.enabled()) return

    const now = Date.now()
    if (!force && now - lastRunAt < minFocusGap) return

    running = true
    lastRunAt = now
    try {
      await task()
    } catch {
      // Silent background sync should never surface uncaught errors.
    } finally {
      running = false
    }
  }

  function onVisibilityChange() {
    if (typeof document !== 'undefined' && !document.hidden) {
      void run(false)
    }
  }

  function onFocusOrOnline() {
    void run(false)
  }

  onMounted(() => {
    timer = setInterval(() => {
      void run(true)
    }, intervalMs)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onFocusOrOnline)
    window.addEventListener('online', onFocusOrOnline)
  })

  onBeforeUnmount(() => {
    disposed = true
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('focus', onFocusOrOnline)
    window.removeEventListener('online', onFocusOrOnline)
  })

  return {
    triggerNow: () => run(true),
  }
}
