import { isDeepStrictEqual } from 'node:util'
import { CrewRelevance, crewIdentityFingerprint, crewShownBindings } from './crew-changes'
import type { CrewReadDependencies } from './crew-read-dependencies'
import { refreshCrewStatuses, type CrewHostDerivation } from './crew-host-derivation'

/** Resets departed/subscriber relevance when entering one-shot read mode; returns true if topology must rebuild. */
export function resetRelevanceForOneShotRead(
  address: string,
  departed: Set<string>,
  partyRelevance: Map<string, CrewRelevance>
): boolean {
  if (departed.size === 0 && partyRelevance.size === 0) {
    return false
  }
  const coveredByDeparted =
    departed.size === 1 && partyRelevance.size === 1 && departed.has(address)
  partyRelevance.clear()
  departed.clear()
  return !coveredByDeparted
}

/** Recomputes union relevance and terminal identity fingerprint after a read. */
export function recomputeCrewRelevanceAndIdentity(
  partyRelevance: ReadonlyMap<string, CrewRelevance>,
  previousRelevance: CrewRelevance | undefined,
  deps: CrewReadDependencies
): { relevance: CrewRelevance | undefined; identity: string | undefined } {
  let relevance: CrewRelevance | undefined
  if (partyRelevance.size === 0) {
    // Without any mounted or departed subscriber relevance, admit all wakes so retained one-shot
    // hosts never drop scoped topology/traffic mutations during the grace window.
    relevance = undefined
  } else {
    // Kept while unchanged, so the session-write scope and its worktree cache hold across wakes.
    const union = CrewRelevance.union(partyRelevance.values())
    relevance = previousRelevance?.sameAs(union) ? previousRelevance : union
  }
  try {
    return { relevance, identity: relevance ? crewIdentityFingerprint(relevance, deps) : undefined }
  } catch {
    return { relevance, identity: undefined }
  }
}

/** Applies incremental status/name wakes onto a live CrewHostDerivation, falling back to a
 *  status-identity rebuild when a shown pane or handle binding changed. */
export function refreshCrewHostStatusOrNames(params: {
  previous: CrewHostDerivation
  deps: CrewReadDependencies
  dirtyStatus: boolean
  renamed: ReadonlySet<string>
  relevance: CrewRelevance | undefined
  buildStatusIdentity: (deps: CrewReadDependencies) => CrewHostDerivation
}): { host: CrewHostDerivation; rebuilt: boolean } {
  const { previous, deps, dirtyStatus, renamed, relevance, buildStatusIdentity } = params
  let rebuilt = false
  let host: CrewHostDerivation
  if (dirtyStatus) {
    const { statuses, ...sources } = deps
    previous.registry.refreshRecordNames(deps.records, renamed)
    if (
      isDeepStrictEqual(
        crewShownBindings(previous.deps.statuses, relevance),
        crewShownBindings(statuses, relevance)
      )
    ) {
      host = refreshCrewStatuses(previous, statuses)
    } else {
      rebuilt = true
      host = buildStatusIdentity({ ...sources, records: previous.deps.records, statuses })
    }
  } else {
    host = previous
  }
  host.registry.refreshRecordNames(deps.records, renamed)
  return {
    rebuilt,
    host: {
      ...host,
      deps: { ...host.deps, name: deps.name, openIdentityRead: deps.openIdentityRead }
    }
  }
}
