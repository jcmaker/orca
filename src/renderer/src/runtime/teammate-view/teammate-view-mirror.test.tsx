// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import type * as StatusFeed from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import {
  buildWorkspaceSessionPayload,
  SESSION_RELEVANT_FIELDS
} from '@/lib/workspace/persistence/workspace-session'
import { buildWorkspaceSessionPatch } from '@/lib/workspace/persistence/workspace-session-patch'
import { HOME, PTY, VIEW, openView, ownerWithATab } from './teammate-view.test-fixture'
import { TEAMMATE_VIEW_SESSION_FIELDS } from '@/lib/workspace/persistence/workspace-session-teammate-views'
import { snapshotKillAllTerminalSurfaceIds } from '@/components/shared/kill-all-terminal-surfaces'
import { collectTerminalProviderSnapshotPtyIds } from '@/components/terminal/provider-snapshots/terminal-provider-snapshot-pty-inventory'
import { buildMobileSessionTabSnapshots } from '@/runtime/sync-runtime-graph/mobile-session-snapshots'
import { indexTerminalTabsByWorktree } from '@/runtime/sync-runtime-graph/graph-state'
import { getRuntimeLivenessTargetWorktrees } from '@/lib/agent-session/hibernation/agent-hibernation-host-evidence'
import { agentSenderAliasParts } from '@/runtime/native-chat/agent-senders/agent-sender-alias-projection'
import { ownWorkspaceKeys } from '@/lib/workspace/ownership/own-workspace-entries'
import { assessWindowCloseRunningWork } from '@/components/terminal/tab-lifecycle/window-close-running-work'

let chatsRunning = false
vi.mock(
  '@/runtime/native-chat/status/structured-agent-session-status-feed',
  async (importOriginal) => {
    const original = await importOriginal<typeof StatusFeed>()
    return {
      ...original,
      // Every chat reads live and working once a test turns this on.
      getStructuredAgentSessionStatusFeed: (
        ...args: Parameters<typeof original.getStructuredAgentSessionStatusFeed>
      ) => {
        const feed = original.getStructuredAgentSessionStatusFeed(...args)
        return chatsRunning
          ? {
              ...feed,
              getSnapshot: () => ({ get: () => ({ status: 'working' }) }),
              getSessionObservation: () => 'live'
            }
          : feed
      }
    }
  }
)

const probedPtyIds: string[] = []
vi.mock('@/components/terminal/tab-lifecycle/pty-running-work-probe', () => ({
  probePtyRunningWork: async (ptyIds: readonly string[]) => {
    probedPtyIds.push(...ptyIds)
    return []
  }
}))

/** Every top-level record that still names one of these keys. */
function recordsNaming(keys: ReadonlySet<string>): string[] {
  return Object.entries(useAppStore.getState()).flatMap(([field, value]) =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).some((name) => keys.has(name))
      ? [field]
      : []
  )
}

/** Every id the view put in the store: its key, its tabs and its files. */
function viewIds(): Set<string> {
  const state = useAppStore.getState()
  return new Set([
    VIEW,
    ...(state.tabsByWorktree[VIEW] ?? []).map((tab) => tab.id),
    ...(state.unifiedTabsByWorktree[VIEW] ?? []).flatMap((tab) => [tab.id, tab.entityId])
  ])
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('viewing a teammate workspace', () => {
  it('classifies every saved session field for a view', () => {
    expect([...TEAMMATE_VIEW_SESSION_FIELDS].sort()).toEqual([...SESSION_RELEVANT_FIELDS].sort())
  })

  it('leaves the session this window saves unchanged while open, after acting and after leaving', async () => {
    ownerWithATab()
    const before = buildWorkspaceSessionPayload(useAppStore.getState())
    const beforePatch = buildWorkspaceSessionPatch(useAppStore.getState(), SESSION_RELEVANT_FIELDS)
    const { leave, unsubscribe } = await openView()

    // Act in the view: pick their file tab and leave an unsaved draft in it.
    const file = useAppStore.getState().openFiles.find((entry) => entry.worktreeId === VIEW)
    const fileTab = useAppStore
      .getState()
      .unifiedTabsByWorktree[VIEW]?.find((tab) => tab.entityId === file?.id)
    expect(file && fileTab).toBeTruthy()
    useAppStore.getState().setEditorDraft(file!.id, 'unsaved')
    useAppStore.getState().markFileDirty(file!.id, true)
    useAppStore.setState((state) => ({
      activeTabId: fileTab!.id,
      workspaceDocHistory: [
        ...state.workspaceDocHistory,
        {
          docLocation: { kind: 'workspace-doc', worktreeId: VIEW, filePath: '/home/notes.md' },
          title: 'notes.md',
          lastVisitedAt: 1,
          visitCount: 1
        }
      ]
    }))
    const drawn = viewIds()
    expect(buildWorkspaceSessionPayload(useAppStore.getState())).toEqual(before)
    expect(buildWorkspaceSessionPatch(useAppStore.getState(), SESSION_RELEVANT_FIELDS)).toEqual(
      beforePatch
    )

    leave()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(recordsNaming(drawn)).toEqual([])
    expect(
      useAppStore.getState().workspaceDocHistory.filter((e) => e.docLocation.worktreeId === VIEW)
    ).toEqual([])
    expect(buildWorkspaceSessionPayload(useAppStore.getState())).toEqual(before)
  })

  it("keeps the view out of every walk over this window's own workspaces", async () => {
    ownerWithATab()
    const { leave } = await openView()
    const state = useAppStore.getState()
    const viewTabIds = new Set((state.tabsByWorktree[VIEW] ?? []).map((tab) => tab.id))

    expect(snapshotKillAllTerminalSurfaceIds(state).filter((id) => viewTabIds.has(id))).toEqual([])
    expect(collectTerminalProviderSnapshotPtyIds(state)).not.toContain(PTY)
    expect(
      buildMobileSessionTabSnapshots(state, false).map((snapshot) => snapshot.worktree)
    ).not.toContain(VIEW)
    expect(indexTerminalTabsByWorktree(state.tabsByWorktree).has(VIEW)).toBe(false)
    // Precondition: the view has terminal and chat buckets a walk could reach.
    expect(Object.keys(state.tabsByWorktree)).toContain(VIEW)
    expect(Object.keys(state.unifiedTabsByWorktree)).toContain(VIEW)
    // Every workspace taken as runtime, so only the walk itself can leave the view out.
    expect([
      ...getRuntimeLivenessTargetWorktrees(state, undefined, {
        kind: 'runtime',
        environmentId: 'env-1'
      }).keys()
    ]).toEqual([HOME])
    // One alias bucket per own workspace map entry, none for the view's.
    expect(agentSenderAliasParts(state)).toHaveLength(
      ownWorkspaceKeys(state.unifiedTabsByWorktree).length +
        ownWorkspaceKeys(state.tabsByWorktree).length
    )
    chatsRunning = true
    try {
      // Her chat is working, yet closing this window stops nothing of hers.
      expect(await assessWindowCloseRunningWork({ isQuitting: false })).toEqual({ kind: 'none' })
    } finally {
      chatsRunning = false
    }
    expect(probedPtyIds).not.toContain(PTY)
    leave()
  })

  it('places her chats on this computer, where her Home runs, not on a host named for the view', async () => {
    ownerWithATab()
    const { leave } = await openView()
    const chat = useAppStore
      .getState()
      .unifiedTabsByWorktree[VIEW]?.find((tab) => tab.contentType === 'agent-session')
    expect(chat?.executionHostId).toBe('local')
    leave()
  })
})
