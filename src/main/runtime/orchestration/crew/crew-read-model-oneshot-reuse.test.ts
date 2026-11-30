import { afterEach, describe, expect, it, vi } from 'vitest'
import { CREW_HOST_GRACE_MS, CrewReadModel } from './crew-read-model'
import { fixture } from './crew-read-model.test-fixture'
import type { CrewInvalidation } from './crew-changes'

describe('CrewReadModel one-shot read host reuse', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reuses one derived host across one-shot read bursts, admits invalidations, and releases after grace', () => {
    vi.useFakeTimers()
    const f = fixture()
    let dependencyReads = 0
    let wakeCallback: ((facets: CrewInvalidation) => void) | undefined
    let unwatchedCount = 0

    const model = new CrewReadModel(
      () => {
        dependencyReads += 1
        return f.deps
      },
      (wake) => {
        wakeCallback = wake
        return () => {
          unwatchedCount += 1
        }
      }
    )

    // Burst of one-shot reads across distinct parties reuses one derived host.
    model.read('term_a')
    model.read('term_b')
    model.read('term_c')
    expect(dependencyReads).toBe(1)
    expect(unwatchedCount).toBe(0)

    // A scoped topology invalidation during the grace window must not be dropped by empty relevance.
    const scopedTopology: CrewInvalidation = Object.assign(new Set(['topology'] as const), {
      parties: new Set(['term_d'])
    })
    wakeCallback?.(scopedTopology)
    model.read('term_d')
    expect(dependencyReads).toBe(2)

    // Subscribing immediately after an unfiltered one-shot read reuses the warm watched host.
    const unsub = model.subscribe(() => undefined, 'term_d')
    model.read('term_d')
    expect(dependencyReads).toBe(2)
    unsub()

    // After the grace window elapses with no subscribers, the watch and host are released.
    vi.advanceTimersByTime(CREW_HOST_GRACE_MS + 1)
    expect(unwatchedCount).toBe(1)

    model.read('term_a')
    expect(dependencyReads).toBe(3)
  })

  it('clears orphaned partyRelevance when an unscoped listener leaves before one-shot reads', () => {
    vi.useFakeTimers()
    const f = fixture()
    let dependencyReads = 0
    let wakeCallback: ((facets: CrewInvalidation) => void) | undefined

    const model = new CrewReadModel(
      () => {
        dependencyReads += 1
        return f.deps
      },
      (wake) => {
        wakeCallback = wake
        return () => undefined
      }
    )

    const unsub = model.subscribe(() => undefined)
    model.read('term_a')
    expect(dependencyReads).toBe(1)
    unsub()

    // One-shot read for a different party must rebuild fresh and reset to unfiltered mode.
    model.read('term_b')
    expect(dependencyReads).toBe(2)

    // Subsequent scoped wake for another party must be admitted rather than dropped by old relevance.
    const scopedTopology: CrewInvalidation = Object.assign(new Set(['topology'] as const), {
      parties: new Set(['term_c'])
    })
    wakeCallback?.(scopedTopology)
    model.read('term_c')
    expect(dependencyReads).toBe(3)
  })

  it('transitions departed scoped party to unfiltered mode on one-shot read without stale relevance', () => {
    vi.useFakeTimers()
    const f = fixture()
    let dependencyReads = 0
    let wakeCallback: ((facets: CrewInvalidation) => void) | undefined

    const model = new CrewReadModel(
      () => {
        dependencyReads += 1
        return f.deps
      },
      (wake) => {
        wakeCallback = wake
        return () => undefined
      }
    )

    const unsub = model.subscribe(() => undefined, 'term_a')
    model.read('term_a')
    expect(dependencyReads).toBe(1)
    unsub()

    // One-shot read for the same departed party reuses the host and clears departed filtering.
    model.read('term_a')
    expect(dependencyReads).toBe(1)

    // Now a scoped wake for another party must be admitted.
    const scopedTopology: CrewInvalidation = Object.assign(new Set(['topology'] as const), {
      parties: new Set(['term_b'])
    })
    wakeCallback?.(scopedTopology)
    model.read('term_b')
    expect(dependencyReads).toBe(2)
  })
})
