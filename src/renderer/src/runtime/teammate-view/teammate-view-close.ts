// Closing a tab in a viewed teammate's workspace closes it in their list on the host, the one
// change to it a view offers; this window's own close (and its PTY rules) never runs for it.
import { toast } from 'sonner'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { toHostSessionTabId } from '../../../../shared/workspace-layout/terminal-surface-id'
import {
  homeOfPersonWorkspace,
  parsePersonWorkspaceKey,
  type PersonWorkspaceKey
} from '../../../../shared/workspace/identity/person-workspace-key'
import { toRuntimeWorktreeSelector } from '../rpc/targets/runtime-worktree-selector'
import { viewedPageTabId } from './teammate-view-mirror'

export function closeViewedTeammateTab(
  view: PersonWorkspaceKey,
  tab: Pick<Tab, 'id' | 'entityId' | 'contentType'>
): void {
  closeInTheirList(view, tab.contentType === 'terminal' ? toHostSessionTabId(tab.entityId) : tab.id)
}

/** A page of theirs, drawn as a row placed on their computer. */
export function closeViewedTeammatePage(view: PersonWorkspaceKey, browserPageId: string): void {
  const tabId = viewedPageTabId(view, browserPageId)
  if (tabId) {
    closeInTheirList(view, tabId)
  }
}

function closeInTheirList(view: PersonWorkspaceKey, tabId: string): void {
  const ref = parsePersonWorkspaceKey(view)
  const home = homeOfPersonWorkspace(view)
  if (!ref || !home) {
    return
  }
  void window.api.runtime
    .call({
      method: 'session.tabs.close',
      params: {
        worktree: toRuntimeWorktreeSelector(home),
        tabId,
        person: { accountId: ref.accountId },
        reason: 'user'
      }
    })
    .then((response) => {
      if (!response.ok) {
        toast.error(response.error.message)
      }
    })
}
