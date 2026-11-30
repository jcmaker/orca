// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT } from '@/components/editor/autosave/editor-autosave'
import { endTeammateView } from './teammate-view-owner'
import { closeViewedTeammateTab } from './teammate-view-close'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
import { handleTerminalWorkspaceKeyDown } from '@/components/terminal/keyboard-shortcuts/terminal-workspace-keydown'
import type { TerminalActivationController } from '@/components/terminal/tab-lifecycle/use-terminal-activation-actions'
import { HOME, VIEW, openView, ownerWithATab } from './teammate-view.test-fixture'
import { useTerminalWorkspaceFoundation } from '@/components/terminal/workbench/use-terminal-workspace-foundation'
import { useTerminalWorkspaceStoreBindings } from '@/components/terminal/workbench/use-terminal-workspace-store-bindings'
import { useTerminalWorkspaceProjection } from '@/components/terminal/workbench/use-terminal-workspace-projection'
import { useTerminalEditorCloseFoundation } from '@/components/terminal/workspace-files/use-terminal-editor-close-foundation'
import { useTerminalEditorCloseQueue } from '@/components/terminal/workspace-files/use-terminal-editor-close-queue'
import { useTerminalEditorCloseDialogActions } from '@/components/terminal/workspace-files/use-terminal-editor-close-dialog-actions'

/** The workbench's own unsaved-changes prompt, as the terminal controller composes it. */
function useEditorClosePrompt() {
  const foundation = useTerminalWorkspaceFoundation()
  const store = Object.assign(foundation, useTerminalWorkspaceStoreBindings(foundation))
  const projection = Object.assign(store, useTerminalWorkspaceProjection(store))
  const closeFoundation = Object.assign(projection, useTerminalEditorCloseFoundation(projection))
  const closeQueue = Object.assign(closeFoundation, useTerminalEditorCloseQueue(closeFoundation))
  return Object.assign(closeQueue, useTerminalEditorCloseDialogActions(closeQueue))
}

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

  it('closes their terminal in their list when the close starts inside it', async () => {
    ownerWithATab()
    const { call, leave } = await openView()
    const before = useAppStore.getState().tabsByWorktree[VIEW]
    const terminal = before![0]!

    // What Cmd+W does with focus in the terminal: its own pane close reaches the tab close.
    closeTerminalTab(terminal.id, { reason: 'user', skipRunningProcessConfirm: true })
    expect(closesInTheirList(call)).toEqual([
      [
        expect.objectContaining({
          params: expect.objectContaining({ tabId: 'tab-1', person: { accountId: 'acct-p' } })
        })
      ]
    ])
    // Their list drops it; this window removes nothing of theirs by itself.
    expect(useAppStore.getState().tabsByWorktree[VIEW]).toBe(before)
    leave()
  })

  it('closes none of the hidden Home’s editors on Close All Editors while viewing', async () => {
    ownerWithATab()
    const { leave } = await openView()
    const handleCloseAllFiles = vi.fn()
    // SAFETY: the key handler reads only these fields before it reaches Close All Editors.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
    const controller = {
      activeWorktreeId: HOME,
      handleCloseAllFiles,
      keybindings: {},
      terminalShortcutPolicy: 'orca-first'
    } as unknown as TerminalActivationController
    const closeAll = () =>
      handleTerminalWorkspaceKeyDown(
        new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', metaKey: true, altKey: true }),
        controller,
        'darwin'
      )

    closeAll()
    expect(handleCloseAllFiles).not.toHaveBeenCalled()
    leave()
    // Precondition: the same keys close the Home's editors with no view open.
    closeAll()
    expect(handleCloseAllFiles).toHaveBeenCalledOnce()
  })

  it('does nothing while viewing on a switch, move or recent-tab shortcut', async () => {
    ownerWithATab()
    useAppStore.getState().createTab(HOME)
    const { leave } = await openView()
    const picks = useAppStore.getState().activeTabIdByWorktree
    const order = useAppStore.getState().tabsByWorktree[HOME]

    for (const command of [
      { type: 'switch', direction: 1, scope: 'all-types' },
      { type: 'switch', direction: 1, scope: 'terminal' },
      { type: 'previous-recent' },
      { type: 'move', direction: -1 }
    ] as const) {
      dispatchWorkspaceTabCommand(command)
    }
    expect(useAppStore.getState().activeTabIdByWorktree).toBe(picks)
    expect(useAppStore.getState().tabsByWorktree[HOME]).toBe(order)
    leave()

    // Precondition: with the view gone, the same switch does move the Home's pick.
    dispatchWorkspaceTabCommand({ type: 'switch', direction: 1, scope: 'terminal' })
    expect(useAppStore.getState().activeTabIdByWorktree[HOME]).not.toBe(picks[HOME])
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

  it('prompts for their unsaved file without making their workspace the owner’s active one', async () => {
    ownerWithATab()
    const { call, leave } = await openView()
    // The workbench's terminal hooks read the PTY bridge, which no test window has.
    vi.stubGlobal('api', { ...window.api, pty: {} })
    const prompt = renderHook(() => useEditorClosePrompt())
    const { file, tab } = viewedFile()
    makeUnsaved(file.id)

    act(() => closeViewedTeammateTab(VIEW, tab))
    await vi.waitFor(() => expect(prompt.result.current.saveDialogFileId).toBe(file.id))
    expect(useAppStore.getState().activeWorktreeId).toBe(HOME)
    await act(async () => {
      await prompt.result.current.handleSaveDialogDiscard()
    })
    await vi.waitFor(() => expect(closesInTheirList(call)).toHaveLength(1))
    expect(useAppStore.getState().activeWorktreeId).toBe(HOME)
    prompt.unmount()
    leave()
    expect(useAppStore.getState().activeWorktreeId).toBe(HOME)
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
