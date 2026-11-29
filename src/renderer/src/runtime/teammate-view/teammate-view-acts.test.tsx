// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT } from '@/components/editor/autosave/editor-autosave'
import { endTeammateView } from './teammate-view-owner'
import { closeViewedTeammateTab } from './teammate-view-close'
import { HOME, VIEW, openView, ownerWithATab } from './teammate-view.test-fixture'

type CloseRequest = { fileId: string; onClosed?: () => void }

function captureCloseRequests(): CloseRequest[] {
  const requests: CloseRequest[] = []
  window.addEventListener(ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT, (event) => {
    if (event instanceof CustomEvent) {
      requests.push(event.detail)
    }
  })
  return requests
}

function viewedFile() {
  const state = useAppStore.getState()
  const file = state.openFiles.find((entry) => entry.worktreeId === VIEW)!
  const tab = state.unifiedTabsByWorktree[VIEW]!.find((entry) => entry.entityId === file.id)!
  return { file, tab }
}

function makeUnsaved(fileId: string): void {
  useAppStore.getState().setEditorDraft(fileId, 'unsaved')
  useAppStore.getState().markFileDirty(fileId, true)
}

const closesInTheirList = (call: ReturnType<typeof vi.fn>) =>
  call.mock.calls.filter(([request]) => request.method === 'session.tabs.close')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('acting in a viewed teammate workspace', () => {
  it('closes the shown tab in their list on Cmd+W, never the hidden Home tab', async () => {
    ownerWithATab()
    const ownTabs = useAppStore.getState().unifiedTabsByWorktree[HOME]
    const { call, leave } = await openView()

    expect(dispatchWorkspaceTabCommand({ type: 'close' })).toBe(true)
    expect(closesInTheirList(call)).toEqual([
      [
        expect.objectContaining({
          params: expect.objectContaining({ person: { accountId: 'acct-p' } })
        })
      ]
    ])
    expect(useAppStore.getState().unifiedTabsByWorktree[HOME]).toBe(ownTabs)
    leave()
  })

  it('asks about unsaved text before closing their file in their list', async () => {
    ownerWithATab()
    const requests = captureCloseRequests()
    const { call, leave } = await openView()
    const { file, tab } = viewedFile()
    makeUnsaved(file.id)

    closeViewedTeammateTab(VIEW, tab)
    expect(requests.map((request) => request.fileId)).toEqual([file.id])
    expect(closesInTheirList(call)).toEqual([])
    requests[0]!.onClosed?.()
    expect(closesInTheirList(call)).toHaveLength(1)
    leave()
  })

  it('asks about unsaved text before leaving, and a Cancel keeps the view', async () => {
    ownerWithATab()
    const requests = captureCloseRequests()
    const { leave } = await openView()
    const { file } = viewedFile()
    makeUnsaved(file.id)

    endTeammateView(HOME, 'back')
    expect(requests.map((request) => request.fileId)).toEqual([file.id])
    expect(useAppStore.getState().teammateViewByHome[HOME]).toBe(VIEW)
    requests[0]!.onClosed?.()
    expect(useAppStore.getState().teammateViewByHome[HOME]).toBeUndefined()
    leave()
  })

  it('never renames their tab or names it in this window', async () => {
    ownerWithATab()
    const { leave } = await openView()
    const before = useAppStore.getState().tabsByWorktree[VIEW]
    useAppStore.getState().setTabCustomTitle(before![0]!.id, 'Mine now')
    expect(useAppStore.getState().tabsByWorktree[VIEW]).toBe(before)
    leave()
  })
})
