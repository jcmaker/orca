// One surface owner for every workspace shortcut, close path and menu command: resolves whether an
// action targets the floating panel, the owner's own workspace, or a viewed teammate's workspace.
// While a teammate's workspace is shown, nothing falls through to the hidden Home by default; every
// built-in keybinding is classified below (allow-listed, teammate-close, or deliberate no-op).
import { KEYBINDING_DEFINITIONS } from '../../../../../shared/keybindings/definitions'
import { matchesRecentTabSwitcherChord } from '../../../../../shared/keybindings/window-shortcut-policy'
import type {
  AgentTabActionId,
  KeybindingActionId,
  KeybindingContext,
  KeybindingOverrides,
  PluginKeybindingActionId,
  TerminalShortcutPolicy
} from '../../../../../shared/keybindings/types'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import {
  homeOfPersonWorkspace,
  isPersonWorkspaceKey,
  type PersonWorkspaceKey
} from '../../../../../shared/workspace/identity/person-workspace-key'
import type { AppState } from '@/store/types'

export type CurrentWorkspaceSurface =
  | { kind: 'none' }
  | { kind: 'floating'; worktreeId: typeof FLOATING_TERMINAL_WORKTREE_ID }
  | { kind: 'own'; worktreeId: string }
  | { kind: 'teammate-view'; homeWorktreeId: string; viewWorktreeId: PersonWorkspaceKey }

export type CurrentWorkspaceSurfaceState = Pick<AppState, 'activeWorktreeId'> & {
  teammateViewByHome?: AppState['teammateViewByHome']
}

export type TeammateViewShortcutPolicy = 'allow' | 'teammate-close' | 'noop'

export type BuiltInKeybindingActionId = Exclude<
  KeybindingActionId,
  PluginKeybindingActionId | AgentTabActionId
>

/** Exhaustive classification of every built-in keybinding while a teammate's workspace is shown.
 *  Adding a new KeybindingActionId fails typecheck and the enumerating test until classified here. */
export const TEAMMATE_VIEW_KEYBINDING_POLICY = {
  // Global: actions that open files in, rename, delete, or navigate away from the hidden Home.
  'worktree.quickOpen': 'noop',
  'worktree.navigateUp': 'noop',
  'worktree.navigateDown': 'noop',
  'workspace.create': 'noop',
  'workspace.rename': 'noop',
  'workspace.delete': 'noop',
  'workspace.selectByIndex': 'noop',
  'worktree.history.back': 'noop',
  'worktree.history.forward': 'noop',
  'sourceControl.sendReviewNotes': 'noop',
  // Global: window chrome, sidebars, zoom, modals and floating panel never touch the hidden Home.
  'app.settings': 'allow',
  'app.forceReload': 'allow',
  'worktree.palette': 'allow',
  'workspace.openBoard': 'allow',
  'voice.dictation': 'allow',
  'view.tasks': 'allow',
  'view.plugins': 'allow',
  'dashboard.toggle': 'allow',
  'sidebar.left.toggle': 'allow',
  'sidebar.right.toggle': 'allow',
  'sidebar.explorer.toggle': 'allow',
  'sidebar.search.toggle': 'allow',
  'sidebar.sourceControl.toggle': 'allow',
  'sidebar.checks.toggle': 'allow',
  'sidebar.ports.toggle': 'allow',
  'sidebar.sleepingWorkspaces.toggle': 'allow',
  'sidebar.childWorkspaces.toggle': 'allow',
  'sidebar.projects.toggleCollapse': 'allow',
  'sidebar.focusWorktreeList': 'allow',
  'floatingTerminal.toggle': 'allow',
  'floatingWorkspace.maximize': 'allow',
  'floatingWorkspace.minimize': 'allow',
  'zoom.in': 'allow',
  'zoom.out': 'allow',
  'zoom.reset': 'allow',
  // Tabs: only Close acts (on the teammate's list); creation, reopen, rename, switch and move no-op.
  'tab.close': 'teammate-close',
  'tab.newTerminal': 'noop',
  'tab.newAgent': 'noop',
  'tab.newBrowser': 'noop',
  'tab.newBrowserSplitRight': 'noop',
  'tab.newSimulator': 'noop',
  'tab.newMarkdown': 'noop',
  'tab.openMarkdown': 'noop',
  'tab.closeAll': 'noop',
  'tab.rename': 'noop',
  'tab.reopenClosed': 'noop',
  'tab.moveLeft': 'noop',
  'tab.moveRight': 'noop',
  'tab.nextSameType': 'noop',
  'tab.previousSameType': 'noop',
  'tab.nextAllTypes': 'noop',
  'tab.previousAllTypes': 'noop',
  'tab.previousRecent': 'noop',
  'tab.nextTerminal': 'noop',
  'tab.previousTerminal': 'noop',
  'tab.selectByIndex': 'noop',
  'tab.openQuickCommandsMenu': 'noop',
  // Browser: teammate pages render on their own computer; none of these may touch hidden Home tabs.
  'browser.find': 'noop',
  'browser.back': 'noop',
  'browser.forward': 'noop',
  'browser.reload': 'noop',
  'browser.hardReload': 'noop',
  'browser.focusAddressBar': 'noop',
  'browser.showHistory': 'noop',
  'browser.grabElement': 'noop',
  'browser.annotateElement': 'noop',
  // Editor: mounted-editor search/navigation is local; workspace fallbacks & settings toggles no-op.
  'editor.find': 'allow',
  'editor.replace': 'allow',
  'editor.markdownPreview': 'allow',
  'editor.copyContext': 'allow',
  'editor.previousChange': 'allow',
  'editor.nextChange': 'allow',
  'editor.save': 'noop',
  'editor.toggleWordWrap': 'noop',
  'editor.toggleChangesView': 'noop',
  'editor.addReviewNote': 'noop',
  // Terminal panes: typing/copy/search/pane-focus stay live; close routes to teammate; mutations no-op.
  'terminal.closePane': 'teammate-close',
  'terminal.copySelection': 'allow',
  'terminal.selectAll': 'allow',
  'terminal.paste': 'allow',
  'terminal.search': 'allow',
  'terminal.clear': 'allow',
  'terminal.focusNextPane': 'allow',
  'terminal.focusPreviousPane': 'allow',
  'terminal.copySessionId': 'allow',
  'terminal.switchInputSource': 'allow',
  'terminal.equalizePaneSizes': 'noop',
  'terminal.expandPane': 'noop',
  'terminal.setTitle': 'noop',
  'terminal.clearPaneTitle': 'noop',
  'terminal.splitRight': 'noop',
  'terminal.splitDown': 'noop',
  'terminal.toggleNativeChat': 'noop',
  // Other non-Home scopes: file explorer sidebar, visible chat find, settings, bot items.
  'chat.find': 'allow',
  'fileExplorer.undo': 'allow',
  'fileExplorer.redo': 'allow',
  'fileExplorer.copyPath': 'allow',
  'fileExplorer.copyRelativePath': 'allow',
  'fileExplorer.delete': 'allow',
  'settings.search': 'allow',
  'botItem.back': 'allow',
  'botItem.previous': 'allow',
  'botItem.next': 'allow'
} as const satisfies Record<BuiltInKeybindingActionId, TeammateViewShortcutPolicy>

const POLICY_BY_ACTION = new Map<string, TeammateViewShortcutPolicy>(
  Object.entries(TEAMMATE_VIEW_KEYBINDING_POLICY)
)

const WORKSPACE_NOOP_KEYBINDINGS: readonly KeybindingActionId[] = KEYBINDING_DEFINITIONS.filter(
  (def) =>
    (def.scope === 'tabs' || def.scope === 'editor') &&
    teammateViewPolicyForKeybinding(def.id) === 'noop'
).map((def) => def.id)

const NAVIGATION_NOOP_KEYBINDINGS = new Set<KeybindingActionId>([
  'tab.previousRecent',
  'tab.nextSameType',
  'tab.previousSameType',
  'tab.nextAllTypes',
  'tab.previousAllTypes',
  'tab.nextTerminal',
  'tab.previousTerminal',
  'tab.moveLeft',
  'tab.moveRight'
])

/** Default-deny policy lookup: unknown, plugin, and per-agent launch bindings are no-ops while viewing. */
export function teammateViewPolicyForKeybinding(
  actionId: KeybindingActionId
): TeammateViewShortcutPolicy {
  if (actionId.startsWith('tab.newAgent.')) {
    return 'noop'
  }
  return POLICY_BY_ACTION.get(actionId) ?? 'noop'
}

/** Resolves the workspace surface the user is currently acting on. */
export function resolveCurrentWorkspaceSurface(
  state: CurrentWorkspaceSurfaceState,
  options?: { floatingWorkspaceFocused?: boolean }
): CurrentWorkspaceSurface {
  if (options?.floatingWorkspaceFocused) {
    return { kind: 'floating', worktreeId: FLOATING_TERMINAL_WORKTREE_ID }
  }
  const active = state.activeWorktreeId
  if (!active) {
    return { kind: 'none' }
  }
  const viewed = state.teammateViewByHome?.[active]
  if (viewed) {
    return { kind: 'teammate-view', homeWorktreeId: active, viewWorktreeId: viewed }
  }
  return { kind: 'own', worktreeId: active }
}

/** Resolves the surface for an explicit worktree key (e.g. a mounted pane or explicit close target). */
export function resolveWorkspaceSurfaceForWorktree(
  worktreeId: string | null | undefined
): CurrentWorkspaceSurface {
  if (!worktreeId) {
    return { kind: 'none' }
  }
  if (worktreeId === FLOATING_TERMINAL_WORKTREE_ID) {
    return { kind: 'floating', worktreeId }
  }
  if (isPersonWorkspaceKey(worktreeId)) {
    return {
      kind: 'teammate-view',
      homeWorktreeId: homeOfPersonWorkspace(worktreeId) ?? '',
      viewWorktreeId: worktreeId
    }
  }
  return { kind: 'own', worktreeId }
}

export function canRunActionOnSurface(
  surface: CurrentWorkspaceSurface,
  actionId: KeybindingActionId
): boolean {
  if (surface.kind !== 'teammate-view') {
    return true
  }
  return teammateViewPolicyForKeybinding(actionId) === 'allow'
}

export function canRunActionOnCurrentSurface(
  state: CurrentWorkspaceSurfaceState,
  actionId: KeybindingActionId,
  options?: { floatingWorkspaceFocused?: boolean }
): boolean {
  return canRunActionOnSurface(resolveCurrentWorkspaceSurface(state, options), actionId)
}

export function canRunActionOnWorktreeSurface(
  worktreeId: string | null | undefined,
  actionId: KeybindingActionId
): boolean {
  return canRunActionOnSurface(resolveWorkspaceSurfaceForWorktree(worktreeId), actionId)
}

function isFocusedTextOrEditorTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  return (
    target.closest('.monaco-editor, [contenteditable]') !== null ||
    target.closest('textarea:not(.xterm-helper-textarea), input') !== null
  )
}

/** Choke point for workspace-level keydowns while a teammate's workspace is shown: either closes on
 *  the teammate's list, lets a focused editor handle its own save, or swallows workspace chords. */
export function handleTeammateViewWorkspaceKeyDown(args: {
  event: KeyboardEvent
  context: KeybindingContext
  keybindings: KeybindingOverrides
  shortcutPlatform: NodeJS.Platform
  terminalShortcutPolicy: TerminalShortcutPolicy | undefined
  previewOwnsClose: boolean
  matchShortcut: (actionId: KeybindingActionId) => boolean
  notifyTerminalCapture: (actionId: KeybindingActionId) => void
  onCloseTab: () => boolean
}): void {
  const {
    event,
    keybindings,
    shortcutPlatform,
    terminalShortcutPolicy,
    context,
    previewOwnsClose,
    matchShortcut,
    notifyTerminalCapture,
    onCloseTab
  } = args
  if (!event.repeat && matchShortcut('tab.close')) {
    if (!previewOwnsClose && onCloseTab()) {
      event.preventDefault()
      notifyTerminalCapture('tab.close')
    }
    return
  }
  if (
    matchesRecentTabSwitcherChord(event, shortcutPlatform, keybindings, {
      context,
      terminalShortcutPolicy
    })
  ) {
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    return
  }
  for (const actionId of WORKSPACE_NOOP_KEYBINDINGS) {
    if (!matchShortcut(actionId)) {
      continue
    }
    // Focused editors own Cmd+S for the viewed teammate's file; only the workspace fallback is blocked.
    if (actionId === 'editor.save' && isFocusedTextOrEditorTarget(event.target)) {
      return
    }
    event.preventDefault()
    if (NAVIGATION_NOOP_KEYBINDINGS.has(actionId)) {
      event.stopPropagation()
      event.stopImmediatePropagation()
    }
    return
  }
}
