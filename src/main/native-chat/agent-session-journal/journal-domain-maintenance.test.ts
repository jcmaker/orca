import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import {
  JOURNAL_RECLAIM_PAGES_PER_SLICE,
  reclaimJournalDomainPage
} from './journal-domain-maintenance'

describe('reclaimJournalDomainPage', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('batches incremental vacuum up to JOURNAL_RECLAIM_PAGES_PER_SLICE pages per slice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-journal-reclaim-'))
    dirs.push(dir)
    const db = new Database(join(dir, 'incremental.db'))
    try {
      db.exec('PRAGMA auto_vacuum = INCREMENTAL; CREATE TABLE t (id INTEGER PRIMARY KEY, b BLOB);')
      const ins = db.prepare('INSERT INTO t (b) VALUES (randomblob(4000))')
      for (let i = 0; i < 40; i += 1) {
        ins.run()
      }
      db.exec('DELETE FROM t;')
      const before = Number(db.pragma('freelist_count', { simple: true }))
      expect(before).toBeGreaterThan(JOURNAL_RECLAIM_PAGES_PER_SLICE)

      const first = reclaimJournalDomainPage(db)
      const afterFirst = Number(db.pragma('freelist_count', { simple: true }))
      expect(first).toEqual({ kind: 'page-reclaim', more: true })
      expect(before - afterFirst).toBe(JOURNAL_RECLAIM_PAGES_PER_SLICE)
    } finally {
      db.close()
    }
  })

  it('returns more=false immediately on auto_vacuum=NONE databases instead of spinning', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-journal-none-'))
    dirs.push(dir)
    const db = new Database(join(dir, 'none.db'))
    try {
      db.exec('PRAGMA auto_vacuum = NONE; CREATE TABLE t (id INTEGER PRIMARY KEY, b BLOB);')
      const ins = db.prepare('INSERT INTO t (b) VALUES (randomblob(4000))')
      for (let i = 0; i < 30; i += 1) {
        ins.run()
      }
      db.exec('DELETE FROM t;')
      expect(Number(db.pragma('freelist_count', { simple: true }))).toBeGreaterThan(
        JOURNAL_RECLAIM_PAGES_PER_SLICE
      )
      expect(reclaimJournalDomainPage(db)).toEqual({ kind: 'page-reclaim', more: false })
    } finally {
      db.close()
    }
  })
})
