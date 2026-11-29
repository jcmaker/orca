// A teammate's workspace drawn into the real store through the real mirror, for tests of what a
// view may and may not do.
import { act, renderHook } from '@testing-library/react'
import { expect, vi, type Mock } from 'vitest'
import { useAppStore } from '@/store/index'
import { personWorkspaceKey } from '../../../../shared/workspace/identity/person-workspace-key'
import { useTeammateViewMirror } from './teammate-view-mirror'

export const HOME = 'folder:home-1'
export const VIEW = personWorkspaceKey({
  folderWorkspaceId: 'home-1',
  botId: 'bot-1',
  accountId: 'acct-p'
})
export const PTY = `${VIEW}@@serve-1`

// A teammate's frame as the host serves it to a watched read (trimmed from a real one).
export const frame = {
  worktree: HOME,
  publicationEpoch: 'renderer:epoch-1',
  snapshotVersion: 3,
  activeGroupId: 'g-1',
  activeTabId: 'tab-1::leaf-1',
  activeTabType: 'terminal',
  tabGroups: [
    {
      id: 'g-1',
      activeTabId: 'tab-1',
      tabOrder: ['tab-1', 'doc-1', 'page-1', 'agent-session:chat-1']
    }
  ],
  tabs: [
    {
      type: 'terminal',
      id: 'tab-1::leaf-1',
      parentTabId: 'tab-1',
      leafId: 'leaf-1',
      title: 'Terminal 1',
      customTitle: null,
      ptyId: PTY,
      parentLayout: {
        root: { type: 'leaf', leafId: 'leaf-1' },
        activeLeafId: 'leaf-1',
        expandedLeafId: null,
        ptyIdsByLeafId: { 'leaf-1': PTY }
      },
      isActive: true,
      status: 'ready',
      terminal: 'term_handle-1'
    },
    {
      type: 'markdown',
      id: 'doc-1',
      title: 'notes.md',
      filePath: '/home/notes.md',
      relativePath: 'notes.md',
      language: 'markdown',
      mode: 'edit',
      isDirty: false,
      isActive: false,
      sourceFileId: 'doc-1',
      sourceFilePath: '/home/notes.md',
      sourceRelativePath: 'notes.md',
      documentVersion: 'v1'
    },
    {
      type: 'browser',
      id: 'page-1',
      title: 'Browser',
      browserWorkspaceId: 'page-1',
      browserPageId: 'page-1',
      browserProfileId: 'default',
      placement: {
        kind: 'client',
        browserHostClientId: 'client-1',
        browserHostGeneration: 1,
        pageHostGeneration: 1
      },
      url: 'https://example.com/',
      faviconUrl: null,
      loading: false,
      canGoBack: false,
      canGoForward: false,
      isActive: false,
      clientHost: { deviceName: 'Laptop', offline: false }
    },
    {
      type: 'agent-session',
      id: 'agent-session:chat-1',
      sessionId: 'chat-1',
      title: 'Plan',
      agent: 'claude',
      isActive: false
    }
  ]
}

export function ownerWithATab(): void {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({ activeWorktreeId: HOME })
  useAppStore.getState().createTab(HOME)
}

/** Opens the view and draws the teammate's frame; returns how to leave and what was drawn. */
export async function openView(): Promise<{ leave: () => void; unsubscribe: Mock; call: Mock }> {
  let push: ((response: unknown) => void) | null = null
  const unsubscribe = vi.fn()
  const callRuntime = vi.fn(async () => ({ ok: true, result: {} }))
  vi.stubGlobal('api', {
    ...window.api,
    runtime: {
      ...window.api?.runtime,
      call: callRuntime,
      subscribe: vi.fn(async (_request: unknown, onResponse: (response: unknown) => void) => {
        push = onResponse
        return { unsubscribe }
      })
    }
  })
  const { unmount } = renderHook(() => useTeammateViewMirror())
  act(() => useAppStore.getState().setTeammateView(HOME, VIEW))
  await vi.waitFor(() => expect(push).not.toBeNull())
  act(() => push?.({ ok: true, result: { type: 'snapshot', ...frame } }))
  // Precondition: the view really drew into this window's store.
  expect(useAppStore.getState().tabsByWorktree[VIEW]?.map((tab) => tab.ptyId)).toEqual([PTY])
  return {
    unsubscribe,
    call: callRuntime,
    leave: () => {
      act(() => useAppStore.getState().setTeammateView(HOME, null))
      unmount()
    }
  }
}
