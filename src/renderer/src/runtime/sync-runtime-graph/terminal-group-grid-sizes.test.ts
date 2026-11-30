// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getCachedTerminalGroupGridSizes,
  invalidateTerminalGroupGridSizes,
  trackTerminalGroupGridSizeObserver
} from './terminal-group-grid-sizes'

const { mockedEntries } = vi.hoisted(() => ({
  mockedEntries: { current: [] as [string, unknown][] }
}))

vi.mock('../hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry', () => ({
  mountedTerminalTabEntries: () => mockedEntries.current
}))

vi.mock('@/lib/pane-manager/terminal-fit/terminal-stable-cell-fit-addon', () => ({
  readTerminalStableCellSize: () => ({ width: 8, height: 16 })
}))

function mountMeasurablePane(fontSize = 14): () => void {
  const workbench = document.createElement('div')
  workbench.setAttribute('data-terminal-workbench-container', '')
  workbench.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)

  const body = document.createElement('div')
  body.dataset.tabGroupBodyId = 'group-1'
  body.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)

  const container = document.createElement('div')
  container.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)
  const host = document.createElement('div')
  host.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)
  const termEl = document.createElement('div')
  host.appendChild(termEl)
  container.appendChild(host)
  body.appendChild(container)
  workbench.appendChild(body)
  document.body.appendChild(workbench)

  mockedEntries.current = [
    [
      'tab-1',
      {
        getManager: () => ({
          getPanes: () => [
            {
              container,
              terminal: {
                element: termEl,
                options: { fontSize, scrollback: 1000 }
              }
            }
          ]
        })
      }
    ]
  ]

  return () => {
    mockedEntries.current = []
    workbench.remove()
  }
}

describe('getCachedTerminalGroupGridSizes', () => {
  afterEach(() => {
    mockedEntries.current = []
    invalidateTerminalGroupGridSizes()
    vi.restoreAllMocks()
  })

  it('caches DOM measurements while workbench-observed and invalidates on explicit invalidation or appearance change', () => {
    const cleanup = mountMeasurablePane(14)
    const settings = { terminalFontFamily: 'Menlo', terminalLineHeight: 1.2 }
    trackTerminalGroupGridSizeObserver(1, true)
    try {
      const querySpy = vi.spyOn(document, 'querySelectorAll')

      const first = getCachedTerminalGroupGridSizes(14, settings)
      const callsAfterFirst = querySpy.mock.calls.length
      const second = getCachedTerminalGroupGridSizes(14, settings)

      expect(first).toBeDefined()
      expect(second).toBe(first)
      expect(callsAfterFirst).toBeGreaterThan(0)
      expect(querySpy).toHaveBeenCalledTimes(callsAfterFirst)

      // Appearance settings change invalidates cache.
      const remeasured = getCachedTerminalGroupGridSizes(14, {
        ...settings,
        terminalFontFamily: 'JetBrains Mono'
      })
      const callsAfterAppearance = querySpy.mock.calls.length
      expect(remeasured).toEqual(first)
      expect(callsAfterAppearance).toBeGreaterThan(callsAfterFirst)

      invalidateTerminalGroupGridSizes()
      const third = getCachedTerminalGroupGridSizes(14, settings)
      const callsAfterInvalidate = querySpy.mock.calls.length
      expect(third).toEqual(first)
      expect(callsAfterInvalidate).toBeGreaterThan(callsAfterAppearance)

      // Different font size misses cache without caching undefined as a stale hit.
      const zoomed = getCachedTerminalGroupGridSizes(16, settings)
      expect(zoomed).toBeUndefined()
      expect(getCachedTerminalGroupGridSizes(14, settings)).toBe(third)
      expect(querySpy).toHaveBeenCalledTimes(callsAfterInvalidate)
    } finally {
      trackTerminalGroupGridSizeObserver(-1, true)
      cleanup()
    }
  })

  it('bypasses cache when only non-workbench (floating) observers or zero observers are active', () => {
    const cleanup = mountMeasurablePane(14)
    trackTerminalGroupGridSizeObserver(1, false)
    try {
      const querySpy = vi.spyOn(document, 'querySelectorAll')
      const first = getCachedTerminalGroupGridSizes(14)
      const callsAfterFirst = querySpy.mock.calls.length
      const second = getCachedTerminalGroupGridSizes(14)
      expect(first).toBeDefined()
      expect(second).toEqual(first)
      expect(querySpy.mock.calls.length).toBeGreaterThan(callsAfterFirst)
    } finally {
      trackTerminalGroupGridSizeObserver(-1, false)
      cleanup()
    }
  })
})
