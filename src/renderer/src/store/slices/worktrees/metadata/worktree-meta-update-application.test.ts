import { describe, expect, it } from 'vitest'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { applyWorktreeUpdates } from './worktree-meta-update-application'

function makeWorktree(overrides: Partial<Worktree> = {}): Worktree {
  return {
    id: 'repo-1::/tmp/repo-1',
    repoId: 'repo-1',
    path: '/tmp/repo-1',
    head: 'abc123',
    branch: 'refs/heads/main',
    isBare: false,
    isMainWorktree: true,
    displayName: 'main',
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1000,
    ...overrides
  }
}

describe('applyWorktreeUpdates', () => {
  it('preserves worktreesByRepo reference identity on a no-op metadata update', () => {
    const wt = makeWorktree()
    const worktreesByRepo: Record<string, Worktree[]> = { 'repo-1': [wt] }

    const next = applyWorktreeUpdates(worktreesByRepo, wt.id, {
      displayName: 'main',
      isUnread: false,
      lastActivityAt: 1000
    })

    expect(next).toBe(worktreesByRepo)
    expect(next['repo-1']).toBe(worktreesByRepo['repo-1'])
  })

  it('clones and updates the matching worktree when a field changes', () => {
    const wt = makeWorktree()
    const worktreesByRepo: Record<string, Worktree[]> = { 'repo-1': [wt] }

    const next = applyWorktreeUpdates(worktreesByRepo, wt.id, {
      isUnread: true
    })

    expect(next).not.toBe(worktreesByRepo)
    expect(next['repo-1']?.[0]?.isUnread).toBe(true)
  })
})
