import { BRIDGE_MAX_ROUTE_PARAM_CHARS } from './mobile-web-shell/bridge/protocol/bridge-caps'
import { translate } from './i18n/mobile-i18n'

/** What a new workspace's session says about how its creation went. */
export type CreatedWorkspaceWarning = {
  /** The host's create warning (e.g. the startup terminal failed to spawn) and any setup note. */
  text?: string
  /** The approved setup couldn't run on an older host; the session shows the update notice. */
  setupNeedsNewerHost?: true
}

// The setup flag rides in `warning`, which every phone shell already forwards to the session page, as an
// invisible marker before the old sentence: older pages show that sentence as before, newer ones the notice.
const SETUP_UPDATE_MARKER = '⁠'

/** The sentence older session pages show for a setup that needs a newer host. */
export function createdSetupNeedsNewerHostLine(): string {
  return translate(
    'newWorkspace.createdSetupReview.hostUnsupported',
    'Approved. Update Orca on the workspace host to run setup for an existing workspace.'
  )
}

/** The host's warning with what running the reviewed setup said; undefined when neither said anything. */
export function createdWorkspaceWarning(
  hostWarning: string | undefined,
  setup?: CreatedWorkspaceWarning
): CreatedWorkspaceWarning | undefined {
  const text = [hostWarning, setup?.text].filter(Boolean).join(' ')
  if (!text && !setup?.setupNeedsNewerHost) {
    return undefined
  }
  return {
    ...(text ? { text } : {}),
    ...(setup?.setupNeedsNewerHost ? { setupNeedsNewerHost: true } : {})
  }
}

/** The session route's `warning` param read back: the host's words, and whether setup needs a newer host. */
export function readCreatedWorkspaceWarning(param: string | undefined): {
  text: string
  setupUpdate: boolean
} {
  const value = param ?? ''
  const marker = value.indexOf(SETUP_UPDATE_MARKER)
  return marker === -1
    ? { text: value.trim(), setupUpdate: false }
    : { text: value.slice(0, marker).trim(), setupUpdate: true }
}

export function hostNewWorktreeSessionRoute(
  hostId: string,
  worktreeId: string,
  worktreeName: string,
  warning?: CreatedWorkspaceWarning
): `/h/${string}/session/${string}?${string}` {
  const params = new URLSearchParams({ name: worktreeName, created: '1' })
  const setup = warning?.setupNeedsNewerHost
    ? `${SETUP_UPDATE_MARKER}${createdSetupNeedsNewerHostLine()}`
    : ''
  // The host's own words can't carry the marker, and are cut to fit what the shell forwards.
  const room = BRIDGE_MAX_ROUTE_PARAM_CHARS - (setup ? setup.length + 1 : 0)
  const text = (warning?.text ?? '').replaceAll(SETUP_UPDATE_MARKER, '').trim()
  const said = [text.length > room ? `${text.slice(0, room - 1)}…` : text, setup]
    .filter(Boolean)
    .join(' ')
  if (said) {
    params.set('warning', said)
  }
  return `/h/${encodeURIComponent(hostId)}/session/${encodeURIComponent(worktreeId)}?${params}`
}
