// Which teammate's workspace this window shows in place of a shared agent's Home. In memory only:
// no session field reads it, so a restart always lands on the owner's own tabs.
import type { StateCreator } from 'zustand'
import type { AppState } from '../../types'
import {
  isPersonWorkspaceKey,
  type PersonWorkspaceKey
} from '../../../../../shared/workspace/identity/person-workspace-key'

export type TeammateViewSlice = {
  /** The teammate workspace shown in place of each Home, by the Home's workspace key. */
  teammateViewByHome: Readonly<Record<string, PersonWorkspaceKey>>
  /** Only `teammate-view-owner.ts` calls this; every entry path goes through it there. */
  setTeammateView: (home: string, view: PersonWorkspaceKey | null) => void
}

export const createTeammateViewSlice: StateCreator<AppState, [], [], TeammateViewSlice> = (
  set
) => ({
  teammateViewByHome: {},
  setTeammateView: (home, view) =>
    set((state) => {
      if ((state.teammateViewByHome[home] ?? null) === view) {
        return state
      }
      const next = { ...state.teammateViewByHome }
      if (view) {
        next[home] = view
      } else {
        delete next[home]
      }
      return { teammateViewByHome: next }
    })
})

/** The workspace the main area draws for the active one: a teammate's in place of a viewed Home. */
export function selectRenderedWorkspaceId(
  state: Pick<AppState, 'activeWorktreeId' | 'teammateViewByHome'>
): string | null {
  const active = state.activeWorktreeId
  return active ? (state.teammateViewByHome[active] ?? active) : null
}

/** Whether the main area shows a teammate's workspace in place of the active one. */
export function selectViewingTeammate(
  state: Pick<AppState, 'activeWorktreeId' | 'teammateViewByHome'>
): boolean {
  return selectRenderedWorkspaceId(state) !== state.activeWorktreeId
}

/** Whether a tab is one drawn from a viewed teammate's workspace: theirs to name, never this window's. */
export function isViewedTeammateTab(
  state: Pick<AppState, 'tabsByWorktree' | 'unifiedTabsByWorktree'>,
  tabId: string
): boolean {
  const inView = (byWorktree: Readonly<Record<string, readonly { id: string }[]>>): boolean =>
    Object.entries(byWorktree).some(
      ([worktreeId, tabs]) =>
        isPersonWorkspaceKey(worktreeId) && tabs.some((tab) => tab.id === tabId)
    )
  return inView(state.tabsByWorktree) || inView(state.unifiedTabsByWorktree)
}
