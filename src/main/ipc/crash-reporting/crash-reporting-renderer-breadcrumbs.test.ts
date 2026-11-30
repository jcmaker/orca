import { describe, expect, it, vi } from 'vitest'
import { TERMINAL_WEBGL_DIAGNOSTIC_BREADCRUMB } from '../../../shared/terminal/diagnostics/terminal-webgl-diagnostics'
import { getCrashBreadcrumbSnapshot } from '../../crash-reporting/breadcrumbs/crash-breadcrumb-store'
import { recordRendererBreadcrumbFromRenderer } from './crash-reporting-renderer-breadcrumbs'

describe('recordRendererBreadcrumbFromRenderer', () => {
  it('keeps different atlas-loss reasons and outcomes separate and coalesces a repeated pair', () => {
    const origin = 'terminal-atlas-test'
    const name = TERMINAL_WEBGL_DIAGNOSTIC_BREADCRUMB
    const kind = 'webgl-atlas-poisoned'
    const first = { kind, reason: 'blank-page-glyph', outcome: 'reset', trigger: 'reveal' }
    const otherReason = { ...first, reason: 'empty-cached-glyph' }
    const otherOutcome = { ...first, outcome: 'refused' }

    vi.useFakeTimers({ toFake: ['Date', 'performance'] })
    try {
      for (const data of [first, otherReason, otherOutcome, first]) {
        recordRendererBreadcrumbFromRenderer({ name, data }, origin)
      }

      const stored = getCrashBreadcrumbSnapshot(origin).filter(
        (breadcrumb) => breadcrumb.name === name && breadcrumb.origin === origin
      )
      expect(stored.map((breadcrumb) => breadcrumb.data)).toEqual([
        { ...first, suppressedSinceLast: 1 },
        otherReason,
        otherOutcome
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('coalesces repeated agent_finish_dropped breadcrumbs per cause', () => {
    const origin = 'agent-finish-dropped-test'
    const name = 'agent_finish_dropped'
    const first = { cause: 'terminal_hidden', tabId: 't1' }
    const repeatSameCause = { cause: 'terminal_hidden', tabId: 't2' }
    const otherCause = { cause: 'suppressed_by_focus', tabId: 't3' }

    vi.useFakeTimers({ toFake: ['Date', 'performance'] })
    try {
      for (const data of [first, repeatSameCause, otherCause]) {
        recordRendererBreadcrumbFromRenderer({ name, data }, origin)
      }

      const stored = getCrashBreadcrumbSnapshot(origin).filter(
        (breadcrumb) => breadcrumb.name === name && breadcrumb.origin === origin
      )
      expect(stored.map((breadcrumb) => breadcrumb.data)).toEqual([
        { ...repeatSameCause, suppressedSinceLast: 1 },
        otherCause
      ])
    } finally {
      vi.useRealTimers()
    }
  })
})
