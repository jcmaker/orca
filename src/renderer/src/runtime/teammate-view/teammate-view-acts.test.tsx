// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import {
  ORCA_EDITOR_REQUEST_CMD_SAVE_EVENT,
  ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT
} from '@/components/editor/autosave/editor-autosave'
import {
  clearClientHostedBrowserRowSelection,
  selectClientHostedBrowserRow
} from '@/runtime/browser/client-hosting/client-hosted-browser-row-state'
import { KEYBINDING_DEFINITIONS } from '../../../../shared/keybindings/definitions'
import { keybindingMatchesAction } from '../../../../shared/keybindings/matching'
import { parseKeybinding } from '../../../../shared/keybindings/parser'
import type { KeybindingOverrides } from '../../../../shared/keybindings/types'
import {
  TEAMMATE_VIEW_KEYBINDING_POLICY,
  teammateViewPolicyForKeybinding
} from '@/lib/workspace/surface/current-workspace-surface'
import {
  createAppCommandHandlers,
  type AppShortcutState
} from '@/lib/app-commands/app-command-handlers'
import { registerWorkspaceShortcutIpcBridge } from '@/hooks/app-commands/workspace-shortcut-ipc-bridge'
import { registerTabLifecycleIpcBridge } from '@/hooks/ipc-events/session-tabs/tab-lifecycle-ipc-bridge'
import { activateTabNumberShortcut } from '@/lib/keyboard/tab-number-shortcuts'
import { useTerminalPaneCloseActions } from '@/components/terminal-pane/layout/close/use-terminal-pane-close-actions'
import type { TerminalPaneBindingController } from '@/components/terminal-pane/layout/ownership/use-terminal-pane-layout-bindings'
import { dispatchTerminalShortcutAction } from '@/components/terminal-pane/input/keyboard/terminal-keyboard-action-dispatch'
import { resolveTerminalShortcutAction } from '@/components/terminal-pane/input/keyboard/terminal-shortcut-policy'
import { handleNativeChatPaneShortcut } from '@/components/native-chat/pane/routing/native-chat-pane-shortcut'
import { matchesNativeChatToggleShortcut } from '@/components/native-chat/pane/routing/native-chat-shortcut'
import { runDeferredSessionReattachChoice } from '@/components/terminal-pane/pty-connection/reattach/deferred-session-reattach-choice'
import type { ConnectPanePtySession } from '@/components/terminal-pane/pty-connection/connect-pane-pty-session'
import { endTeammateView } from './teammate-view-owner'
import { closeViewedTeammateTab } from './teammate-view-close'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
import { handleTerminalWorkspaceKeyDown } from '@/components/terminal/keyboard-shortcuts/terminal-workspace-keydown'
import type { TerminalActivationController } from '@/components/terminal/tab-lifecycle/use-terminal-activation-actions'
import { HOME, PTY, VIEW, openView, ownerWithATab } from './teammate-view.test-fixture'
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
  clearClientHostedBrowserRowSelection()
  vi.unstubAllGlobals()
})

const KEY_CODE_MAP: Record<string, { key: string; code: string }> = {
  BracketLeft: { key: '[', code: 'BracketLeft' },
  BracketRight: { key: ']', code: 'BracketRight' },
  Comma: { key: ',', code: 'Comma' },
  Equal: { key: '=', code: 'Equal' },
  Minus: { key: '-', code: 'Minus' },
  Plus: { key: '+', code: 'Equal' },
  NumpadAdd: { key: '+', code: 'NumpadAdd' },
  NumpadSubtract: { key: '-', code: 'NumpadSubtract' },
  Space: { key: ' ', code: 'Space' }
}

function keyboardEventForBinding(binding: string): KeyboardEvent {
  const parsed = parseKeybinding(binding)
  if (!parsed) {
    throw new Error(`Unparseable binding: ${binding}`)
  }
  const mapped = KEY_CODE_MAP[parsed.key]
  const key = mapped
    ? mapped.key
    : parsed.key.length === 1
      ? parsed.shift
        ? parsed.key.toUpperCase()
        : parsed.key.toLowerCase()
      : parsed.key
  const code = mapped
    ? mapped.code
    : /^[A-Z]$/.test(parsed.key)
      ? `Key${parsed.key}`
      : /^[0-9]$/.test(parsed.key)
        ? `Digit${parsed.key}`
        : parsed.key
  return new KeyboardEvent('keydown', {
    key,
    code,
    metaKey: parsed.mod || parsed.meta,
    ctrlKey: parsed.control,
    altKey: parsed.alt,
    shiftKey: parsed.shift,
    cancelable: true
  })
}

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

  it('closes a selected teammate browser page row on Cmd+W instead of the tab underneath', async () => {
    ownerWithATab()
    const ownTabs = useAppStore.getState().unifiedTabsByWorktree[HOME]
    const { call, leave } = await openView()

    const group = useAppStore.getState().groupsByWorktree[VIEW]![0]!
    selectClientHostedBrowserRow({
      worktreeId: VIEW,
      browserPageId: 'page-1',
      groupId: group.id,
      groupActiveTabIdAtSelection: group.activeTabId
    })
    expect(dispatchWorkspaceTabCommand({ type: 'close' })).toBe(true)
    expect(closesInTheirList(call)).toEqual([
      [
        expect.objectContaining({
          params: expect.objectContaining({
            tabId: 'page-1',
            person: { accountId: 'acct-p' },
            reason: 'user'
          })
        })
      ]
    ])
    expect(useAppStore.getState().unifiedTabsByWorktree[HOME]).toBe(ownTabs)
    leave()
  })

  it('closes a split pane in a viewed teammate terminal without opening the running-process dialog and ignores cleanup', async () => {
    ownerWithATab()
    const { call, leave } = await openView()
    const terminal = useAppStore.getState().tabsByWorktree[VIEW]![0]!
    const probeSpy = vi.fn()
    vi.stubGlobal('api', {
      ...window.api,
      pty: { getForegroundProcess: probeSpy }
    })
    const closePane = vi.fn()
    const setPendingCloseConfirmation = vi.fn()
    const updateSettings = vi.fn()
    const onCloseTab = vi.fn()
    const manager = {
      getPanes: () => [{ id: 1 }, { id: 2 }],
      getActivePane: () => ({ id: 2 }),
      getLeafId: (paneId: number) => (paneId === 1 ? 'leaf-1' : 'leaf-2'),
      closePane
    }
    const transports = new Map([[2, { getPtyId: () => PTY }]])
    // SAFETY: useTerminalPaneCloseActions reads only these controller fields during close requests.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
    const controller = {
      clearSessionRestoredBannerForPane: vi.fn(),
      managerRef: { current: manager },
      onCloseTab,
      paneTransportsRef: { current: transports },
      pendingCloseConfirmation: null,
      setPendingCloseConfirmation,
      setTerminalErrorsByPaneId: vi.fn(),
      syncPanePtyLayoutBinding: vi.fn(),
      syncPanePtyLayoutBindingForLeaf: vi.fn(),
      tabId: terminal.id,
      updateSettings,
      worktreeId: VIEW
    } as unknown as TerminalPaneBindingController

    const { result, unmount } = renderHook(() => useTerminalPaneCloseActions(controller))
    act(() => result.current.handleRequestClosePane(2))
    expect(closesInTheirList(call)).toEqual([
      [
        expect.objectContaining({
          params: expect.objectContaining({
            tabId: 'tab-1::leaf-2',
            person: { accountId: 'acct-p' },
            reason: 'user'
          })
        })
      ]
    ])
    expect(probeSpy).not.toHaveBeenCalled()
    expect(setPendingCloseConfirmation).not.toHaveBeenCalled()
    expect(updateSettings).not.toHaveBeenCalled()
    expect(closePane).not.toHaveBeenCalled()

    // Non-user reconciliation cleanup must not echo a user close back to the host.
    act(() => result.current.executeClosePane(2, 'cleanup'))
    expect(closesInTheirList(call)).toHaveLength(1)

    unmount()
    leave()
  })

  it('keeps a Home split landing group intact on Cmd+W while viewing and never spawns a viewed terminal', async () => {
    ownerWithATab()
    const baseGroups = useAppStore.getState().groupsByWorktree[HOME] ?? []
    const landingGroup = {
      id: 'landing-g',
      worktreeId: HOME,
      activeTabId: null,
      tabOrder: []
    }
    useAppStore.setState((s) => ({
      groupsByWorktree: { ...s.groupsByWorktree, [HOME]: [...baseGroups, landingGroup] },
      activeGroupIdByWorktree: { ...s.activeGroupIdByWorktree, [HOME]: landingGroup.id },
      splitLandingGroupIds: { ...s.splitLandingGroupIds, [landingGroup.id]: HOME }
    }))
    const groupsBefore = useAppStore.getState().groupsByWorktree[HOME]
    const { call, leave } = await openView()

    expect(dispatchWorkspaceTabCommand({ type: 'close' })).toBe(true)
    expect(closesInTheirList(call)).toHaveLength(1)
    expect(useAppStore.getState().groupsByWorktree[HOME]).toBe(groupsBefore)

    const terminal = useAppStore.getState().tabsByWorktree[VIEW]![0]!
    const attach = vi.fn()
    const startFreshSpawn = vi.fn()
    // SAFETY: person-workspace branch reads only deps, cols/rows, transport.attach and callback capture.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
    const session = {
      deps: {
        worktreeId: VIEW,
        tabId: terminal.id,
        restoredLeafId: null,
        restoredPtyIdByLeafId: null
      },
      cols: 80,
      rows: 24,
      transport: { attach },
      reportError: vi.fn(),
      captureTransportOutputCallbacks: () => ({ callbacks: {} }),
      startFreshSpawn
    } as unknown as ConnectPanePtySession
    runDeferredSessionReattachChoice(session)
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ existingPtyId: PTY }))
    expect(startFreshSpawn).not.toHaveBeenCalled()
    leave()
  })

  it('walks every registered workspace keybinding and menu command while viewing without mutating Home', async () => {
    ownerWithATab()
    const init = useAppStore.getState()
    init.createTab(HOME)
    init.openFile({
      filePath: '/home/owner.md',
      relativePath: 'owner.md',
      worktreeId: HOME,
      language: 'markdown',
      mode: 'edit'
    })
    const homeFile = useAppStore.getState().openFiles.find((file) => file.worktreeId === HOME)!
    useAppStore.getState().setActiveFile(homeFile.id)
    useAppStore.getState().setActiveTabType('editor', HOME)

    // Exhaustiveness gate: every non-agent registered keybinding must be classified in the choke point.
    for (const def of KEYBINDING_DEFINITIONS) {
      if (!def.id.startsWith('tab.newAgent.')) {
        expect(
          TEAMMATE_VIEW_KEYBINDING_POLICY,
          `Unclassified keybinding: ${def.id}`
        ).toHaveProperty(def.id)
      }
    }

    const { call, leave } = await openView()
    const homeSnapshot = () => {
      const s = useAppStore.getState()
      return {
        activeWorktreeId: s.activeWorktreeId,
        activeTabId: s.activeTabId,
        activeFileId: s.activeFileId,
        activeTabType: s.activeTabType,
        activeTabPick: s.activeTabIdByWorktree[HOME],
        unifiedTabs: JSON.stringify(s.unifiedTabsByWorktree[HOME]),
        terminalTabs: JSON.stringify(s.tabsByWorktree[HOME]),
        groups: JSON.stringify(s.groupsByWorktree[HOME]),
        layout: JSON.stringify(s.layoutByWorktree[HOME]),
        homeFiles: JSON.stringify(s.openFiles.filter((file) => file.worktreeId === HOME)),
        settings: JSON.stringify(s.settings)
      }
    }
    const before = homeSnapshot()

    const saveRequests: string[] = []
    const onSave = (event: Event): void => {
      if (event instanceof CustomEvent) {
        saveRequests.push(event.detail.fileId)
      }
    }
    window.addEventListener(ORCA_EDITOR_REQUEST_CMD_SAVE_EVENT, onSave)

    const homeSpies = {
      handleNewTab: vi.fn(),
      handleNewBrowserTab: vi.fn(),
      handleNewBrowserTabSplitRight: vi.fn(),
      handleNewSimulatorTab: vi.fn(),
      handleNewFile: vi.fn(),
      handleCloseAllFiles: vi.fn()
    }
    const paneSpies = {
      onRequestClosePane: vi.fn(),
      onSetTitle: vi.fn(),
      onClearPaneTitle: vi.fn(),
      toggleExpandPane: vi.fn(),
      persistLayoutSnapshot: vi.fn(),
      onSplitRight: vi.fn(),
      onSplitDown: vi.fn(),
      onEqualizePaneSizes: vi.fn()
    }
    const viewedTerminal = useAppStore.getState().tabsByWorktree[VIEW]![0]!
    const paneManager = {
      getPanes: () => [
        {
          id: 1,
          leafId: '00000000-0000-4000-8000-000000000001',
          terminal: {
            selectAll: vi.fn(),
            getSelection: () => '',
            scrollToLine: vi.fn(),
            scrollToBottom: vi.fn(),
            focus: vi.fn()
          }
        },
        {
          id: 2,
          leafId: '00000000-0000-4000-8000-000000000002',
          terminal: {
            selectAll: vi.fn(),
            getSelection: () => '',
            scrollToLine: vi.fn(),
            scrollToBottom: vi.fn(),
            focus: vi.fn()
          }
        }
      ],
      getActivePane: () => ({
        id: 1,
        leafId: '00000000-0000-4000-8000-000000000001',
        terminal: {
          selectAll: vi.fn(),
          getSelection: () => '',
          scrollToLine: vi.fn(),
          scrollToBottom: vi.fn(),
          focus: vi.fn()
        }
      }),
      setActivePane: vi.fn(),
      splitPane: vi.fn()
    }

    // 1. Walk EVERY registered keybinding in KEYBINDING_DEFINITIONS while viewing.
    for (const def of KEYBINDING_DEFINITIONS) {
      const binding = def.defaultBindings.darwin[0] ?? 'Mod+Alt+Shift+F1'
      const overrides: KeybindingOverrides =
        def.defaultBindings.darwin.length > 0 ? {} : { [def.id]: [binding] }
      const event = keyboardEventForBinding(binding)
      expect(
        keybindingMatchesAction(def.id, event, 'darwin', overrides, {
          context: def.scope === 'terminal' ? 'terminal' : 'app',
          terminalShortcutPolicy: 'orca-first'
        }),
        `Synthesized chord ${binding} must match ${def.id}`
      ).toBe(true)

      const closesBefore = closesInTheirList(call).length
      // SAFETY: only the shortcut fields of TerminalActivationController are read here.
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
      const controller = {
        activeWorktreeId: HOME,
        ...homeSpies,
        keybindings: overrides,
        mobileEmulatorEnabled: true,
        terminalShortcutPolicy: 'orca-first'
      } as unknown as TerminalActivationController
      handleTerminalWorkspaceKeyDown(event, controller, 'darwin')

      // App-level command handlers (tab.rename, workspace.rename, worktree.history.*, etc.).
      // SAFETY: only shortcut fields read by createAppCommandHandlers are provided.
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
      const appState = {
        activeView: 'terminal',
        activeWorktreeId: HOME,
        actions: {
          toggleSidebar: vi.fn(),
          toggleRightSidebar: vi.fn(),
          showRightSidebarFiles: vi.fn(),
          showRightSidebarSearch: vi.fn(),
          setRightSidebarTab: vi.fn(),
          setRightSidebarOpen: vi.fn(),
          openDiffNotesSendMenuForActiveWorktree: vi.fn(() => false)
        },
        creationLayoutActive: false,
        floatingTerminalEnabled: false,
        floatingTerminalOpen: false,
        floatingVisibleTabCount: 0,
        keybindings: overrides,
        openFloatingWorkspaceMaximized: vi.fn(),
        pluginCommands: [],
        setFloatingTerminalOpen: vi.fn(),
        terminalShortcutPolicy: 'orca-first',
        workspaceChromeActive: true
      } as unknown as AppShortcutState
      const appHandlers = createAppCommandHandlers(appState, undefined, 'app')
      if (teammateViewPolicyForKeybinding(def.id) !== 'allow') {
        appHandlers.get(def.id)?.()
      }

      if (def.scope === 'terminal') {
        const terminalAction = resolveTerminalShortcutAction(
          event,
          true,
          'false',
          0,
          false,
          overrides
        )
        if (
          terminalAction &&
          terminalAction.type !== 'sendInput' &&
          terminalAction.type !== 'switchInputSource' &&
          terminalAction.type !== 'trackNativeOptionDeadKey'
        ) {
          // SAFETY: only the dispatch fields touched by terminal actions are provided.
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
          const typedPaneManager = paneManager as never
          dispatchTerminalShortcutAction(terminalAction, event, typedPaneManager, {
            tabId: viewedTerminal.id,
            worktreeId: VIEW,
            fallbackCwd: '/home',
            expandedPaneIdRef: { current: null },
            setExpandedPane: vi.fn(),
            restoreExpandedLayout: vi.fn(),
            refreshPaneSizes: vi.fn(),
            persistLayoutSnapshot: paneSpies.persistLayoutSnapshot,
            toggleExpandPane: paneSpies.toggleExpandPane,
            setSearchOpen: vi.fn(),
            focusSearchInput: vi.fn(),
            searchOpenRef: { current: false },
            onRequestClosePane: paneSpies.onRequestClosePane,
            onClearPaneScrollback: vi.fn(),
            onSetTitle: paneSpies.onSetTitle,
            onClearPaneTitle: paneSpies.onClearPaneTitle,
            paneTransportsRef: { current: new Map() },
            paneCwdRef: { current: new Map() },
            managerRef: { current: typedPaneManager },
            getKeyboardSplitTelemetrySource: () => 'keyboard',
            armNativeOnlyShortcut: vi.fn()
          })
        }
        handleNativeChatPaneShortcut(event, overrides, {
          onSplitRight: paneSpies.onSplitRight,
          onSplitDown: paneSpies.onSplitDown,
          canEqualizePaneSizes: true,
          onEqualizePaneSizes: paneSpies.onEqualizePaneSizes
        })
        expect(matchesNativeChatToggleShortcut(event, 'darwin', overrides)).toBe(false)
      }

      const policy = teammateViewPolicyForKeybinding(def.id)
      if (policy === 'noop') {
        expect(closesInTheirList(call).length, `${def.id} must not close a tab`).toBe(closesBefore)
      }
      expect(homeSnapshot(), `Home state mutated by keybinding ${def.id}`).toEqual(before)
    }

    expect(homeSpies.handleNewTab).not.toHaveBeenCalled()
    expect(homeSpies.handleNewBrowserTab).not.toHaveBeenCalled()
    expect(homeSpies.handleNewBrowserTabSplitRight).not.toHaveBeenCalled()
    expect(homeSpies.handleNewSimulatorTab).not.toHaveBeenCalled()
    expect(homeSpies.handleNewFile).not.toHaveBeenCalled()
    expect(homeSpies.handleCloseAllFiles).not.toHaveBeenCalled()
    expect(saveRequests).toEqual([])
    expect(paneSpies.onSetTitle).not.toHaveBeenCalled()
    expect(paneSpies.onClearPaneTitle).not.toHaveBeenCalled()
    expect(paneSpies.toggleExpandPane).not.toHaveBeenCalled()
    expect(paneSpies.onSplitRight).not.toHaveBeenCalled()
    expect(paneSpies.onSplitDown).not.toHaveBeenCalled()
    expect(paneSpies.onEqualizePaneSizes).not.toHaveBeenCalled()
    expect(paneManager.splitPane).not.toHaveBeenCalled()
    expect(paneSpies.onRequestClosePane).toHaveBeenCalledOnce()

    // 2. Walk EVERY registered menu / window IPC workspace command while viewing.
    const ipcCallbacks: Record<string, ((...args: unknown[]) => void)[]> = {}
    const captureIpc = (name: string) => (cb: (...args: unknown[]) => void) => {
      ;(ipcCallbacks[name] ??= []).push(cb)
      return () => undefined
    }
    vi.stubGlobal('api', {
      ...window.api,
      ui: {
        onOpenQuickOpen: captureIpc('onOpenQuickOpen'),
        onToggleQuickCommandsMenu: captureIpc('onToggleQuickCommandsMenu'),
        onOpenNewWorkspace: captureIpc('onOpenNewWorkspace'),
        onOpenWorkspaceBoard: captureIpc('onOpenWorkspaceBoard'),
        onToggleAgentDashboard: captureIpc('onToggleAgentDashboard'),
        onOpenTasks: captureIpc('onOpenTasks'),
        onJumpToWorktreeIndex: captureIpc('onJumpToWorktreeIndex'),
        onJumpToTabIndex: captureIpc('onJumpToTabIndex'),
        onWorktreeHistoryNavigate: captureIpc('onWorktreeHistoryNavigate'),
        onToggleStatusBar: captureIpc('onToggleStatusBar'),
        onBrowserPageTabShortcut: captureIpc('onBrowserPageTabShortcut'),
        onCloseActiveTab: captureIpc('onCloseActiveTab'),
        onCloseFloatingItem: captureIpc('onCloseFloatingItem'),
        onSelectFloatingIndex: captureIpc('onSelectFloatingIndex'),
        onSwitchRecentTab: captureIpc('onSwitchRecentTab')
      }
    })
    const unsubs: (() => void)[] = []
    registerWorkspaceShortcutIpcBridge(unsubs)
    registerTabLifecycleIpcBridge(unsubs)

    const closesBeforeMenu = closesInTheirList(call).length
    ipcCallbacks.onOpenQuickOpen?.forEach((cb) => cb())
    expect(useAppStore.getState().activeModal).toBe('none')
    ipcCallbacks.onToggleQuickCommandsMenu?.forEach((cb) => cb())
    ipcCallbacks.onOpenNewWorkspace?.forEach((cb) => cb())
    ipcCallbacks.onJumpToWorktreeIndex?.forEach((cb) => cb(0))
    ipcCallbacks.onJumpToTabIndex?.forEach((cb) => cb(0))
    ipcCallbacks.onWorktreeHistoryNavigate?.forEach((cb) => cb('back'))
    ipcCallbacks.onWorktreeHistoryNavigate?.forEach((cb) => cb('forward'))
    ipcCallbacks.onSwitchRecentTab?.forEach((cb) => cb())
    expect(activateTabNumberShortcut(0)).toBe(false)
    expect(closesInTheirList(call).length).toBe(closesBeforeMenu)
    expect(homeSnapshot()).toEqual(before)

    // Menu Close Tab closes the viewed teammate's tab, never Home's.
    ipcCallbacks.onCloseActiveTab?.forEach((cb) => cb())
    expect(closesInTheirList(call).length).toBe(closesBeforeMenu + 1)
    expect(homeSnapshot()).toEqual(before)

    // 3. Precondition (owner's own behavior when NOT viewing stays intact).
    leave()
    // SAFETY: only shortcut fields read by handleTerminalWorkspaceKeyDown are provided.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
    const ownController = {
      activeWorktreeId: HOME,
      ...homeSpies,
      keybindings: {},
      mobileEmulatorEnabled: true,
      terminalShortcutPolicy: 'orca-first'
    } as unknown as TerminalActivationController
    handleTerminalWorkspaceKeyDown(keyboardEventForBinding('Mod+T'), ownController, 'darwin')
    expect(homeSpies.handleNewTab).toHaveBeenCalledOnce()
    handleTerminalWorkspaceKeyDown(keyboardEventForBinding('Mod+Alt+W'), ownController, 'darwin')
    expect(homeSpies.handleCloseAllFiles).toHaveBeenCalledOnce()
    expect(activateTabNumberShortcut(0)).toBe(true)

    window.removeEventListener(ORCA_EDITOR_REQUEST_CMD_SAVE_EVENT, onSave)
  })
})
