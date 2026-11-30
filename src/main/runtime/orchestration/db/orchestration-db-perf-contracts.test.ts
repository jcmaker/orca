import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_STATUS_STALE_AFTER_MS } from '../../../../shared/agent-status/contracts/agent-status-freshness'
import { OrchestrationDb } from './orchestration-db'
import { withPresentationCompletionSource } from './dispatch-context/presentation-completion-source'
import { completionTable } from './dispatch-context/presentation-completion-schema'
import { OrchestrationDbMaintenance } from './maintenance/orchestration-db-maintenance'
import { recentOpenApprovalReports } from '../workers/approvals/worker-approval-report'

function captureSelectPlans<T>(
  db: OrchestrationDb,
  run: () => T
): { result: T; queries: { sql: string; plan: string[] }[] } {
  const captured: { sql: string; params: unknown[] }[] = []
  const origPrepare = db.db.prepare.bind(db.db)
  const spy = vi.spyOn(db.db, 'prepare').mockImplementation(((sql: string) => {
    const stmt = origPrepare(sql)
    if (/^\s*SELECT\b/i.test(sql)) {
      const origAll = stmt.all.bind(stmt)
      const origIterate = stmt.iterate.bind(stmt)
      stmt.all = ((...args: unknown[]) => {
        captured.push({ sql, params: args })
        return origAll(...(args as Parameters<typeof origAll>))
      }) as typeof stmt.all
      stmt.iterate = ((...args: unknown[]) => {
        captured.push({ sql, params: args })
        return origIterate(...(args as Parameters<typeof origIterate>))
      }) as typeof stmt.iterate
    }
    return stmt
  }) as typeof db.db.prepare)

  let result: T
  try {
    result = run()
  } finally {
    spy.mockRestore()
  }

  const queries = captured.map(({ sql, params }) => ({
    sql,
    plan: (
      origPrepare(`EXPLAIN QUERY PLAN ${sql}`).all(
        ...(params as Parameters<ReturnType<typeof origPrepare>['all']>)
      ) as { detail?: unknown }[]
    ).map((row) => String(row.detail ?? ''))
  }))
  return { result, queries }
}

describe('orchestration db perf contracts', () => {
  const dbs: OrchestrationDb[] = []
  afterEach(() => {
    vi.useRealTimers()
    dbs.splice(0).forEach((db) => db.close())
  })

  it('configures a 32 MiB SQLite page cache on open', () => {
    const db = new OrchestrationDb(':memory:')
    dbs.push(db)
    expect(Number(db.db.pragma('cache_size', { simple: true }))).toBe(-32768)
  })

  it('reads recent open approval reports via idx_messages_stop_reports_type_seq without TEMP B-TREE', () => {
    const db = new OrchestrationDb(':memory:')
    dbs.push(db)

    const call = captureSelectPlans(db, () => recentOpenApprovalReports(db))
    expect(call.result).toEqual([])
    const approvalQuery = call.queries.find((q) =>
      q.sql.includes('idx_messages_stop_reports_type_seq')
    )
    expect(approvalQuery).toBeDefined()
    expect(
      approvalQuery!.plan.some((line) =>
        line.includes('SEARCH o USING INDEX idx_messages_stop_reports_type_seq (type=?)')
      )
    ).toBe(true)
    expect(approvalQuery!.plan.some((line) => line.includes('TEMP B-TREE'))).toBe(false)
  })

  it('bounds presentation completion rebuild using idx_dispatch_crew_recent without a full table scan', () => {
    const db = new OrchestrationDb(':memory:')
    dbs.push(db)

    const now = Date.UTC(2026, 10, 29, 12, 0, 0)
    const oldIso = new Date(now - AGENT_STATUS_STALE_AFTER_MS - 10 * 86_400_000).toISOString()
    const recentIso = new Date(now - 60_000).toISOString()
    const run = db.createRun({
      objective: 'completion bound check',
      coordinatorHandle: null,
      coordinatorPaneKey: null
    })
    const insert = db.db.prepare(
      `INSERT INTO dispatch_contexts (
        id, run_id, task_id, status, completed_at, created_at
      ) VALUES (?, ?, ?, 'completed', ?, ?)`
    )
    insert.run('ctx_old', run.id, 'task_old', oldIso, oldIso)
    insert.run('ctx_recent', run.id, 'task_recent', recentIso, recentIso)

    const call = captureSelectPlans(db, () =>
      withPresentationCompletionSource(db.db, now, () => {
        const rows = db.db.prepare(`SELECT id FROM temp.${completionTable}`).all() as {
          id: string
        }[]
        return rows.map((row) => row.id)
      })
    )
    expect(call.result).toEqual(['ctx_recent'])
    const rebuildQuery = call.queries.find((q) => q.sql.includes('julianday(completed_at)'))
    expect(rebuildQuery).toBeDefined()
    expect(
      rebuildQuery!.plan.some((line) => line.includes('USING INDEX idx_dispatch_crew_recent'))
    ).toBe(true)
    expect(rebuildQuery!.plan.some((line) => line.startsWith('SCAN '))).toBe(false)
  })

  it('does not call shrink_memory on non-prune 60s maintenance passes', async () => {
    const db = new OrchestrationDb(':memory:')
    dbs.push(db)

    const maintenance = new OrchestrationDbMaintenance(db, () => false, {
      isLiveHandle: () => false,
      isLivePane: () => false,
      waitedMailboxes: () => []
    })
    const pragmaSpy = vi.spyOn(db.db, 'pragma')

    // First pass runs an hourly prune (since prunedAt starts at -Infinity) and shrinks once.
    await (maintenance as unknown as { pass: () => Promise<void> }).pass()
    const afterPruneShrinks = pragmaSpy.mock.calls.filter(
      ([sql]) => typeof sql === 'string' && sql.includes('shrink_memory')
    ).length
    expect(afterPruneShrinks).toBe(1)

    // Subsequent 60s pass before PRUNE_INTERVAL_MS skips prune and must not flush the page cache.
    await (maintenance as unknown as { pass: () => Promise<void> }).pass()
    const afterNonPruneShrinks = pragmaSpy.mock.calls.filter(
      ([sql]) => typeof sql === 'string' && sql.includes('shrink_memory')
    ).length
    expect(afterNonPruneShrinks).toBe(1)

    await maintenance.stop()
  })
})
