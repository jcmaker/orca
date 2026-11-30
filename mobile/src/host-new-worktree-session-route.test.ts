import { expect, it } from 'vitest'
import {
  createdWorkspaceWarning,
  hostNewWorktreeSessionRoute,
  readCreatedWorkspaceWarning
} from './host-new-worktree-session-route'

const roundTrip = (hostWarning: string | undefined, setupNeedsNewerHost: boolean) => {
  const route = hostNewWorktreeSessionRoute(
    'host-1',
    'wt-1',
    'feature',
    createdWorkspaceWarning(
      hostWarning,
      setupNeedsNewerHost ? { setupNeedsNewerHost: true } : undefined
    )
  )
  const warning = new URLSearchParams(route.split('?')[1]).get('warning') ?? undefined
  return readCreatedWorkspaceWarning(warning)
}

// The setup flag must survive beside the host's own warning, through the one param every shell forwards.
it('reads back the host warning and the setup flag apart', () => {
  expect([
    roundTrip('Startup terminal failed.', true),
    roundTrip(undefined, true),
    roundTrip('Startup terminal failed.', false),
    roundTrip(undefined, false),
    roundTrip('a\u2060b', false)
  ]).toEqual([
    { text: 'Startup terminal failed.', setupUpdate: true },
    { text: '', setupUpdate: true },
    { text: 'Startup terminal failed.', setupUpdate: false },
    { text: '', setupUpdate: false },
    { text: 'ab', setupUpdate: false }
  ])
  const long = new URLSearchParams(
    hostNewWorktreeSessionRoute(
      'host-1',
      'wt-1',
      'feature',
      createdWorkspaceWarning('x'.repeat(2000), { setupNeedsNewerHost: true })
    ).split('?')[1]
  ).get('warning')
  expect(long?.length).toBeLessThanOrEqual(1024)
  expect(readCreatedWorkspaceWarning(long ?? undefined).setupUpdate).toBe(true)
})
