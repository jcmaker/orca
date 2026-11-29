// A terminal in a teammate's workspace, as the owner views it: attached to their PTY on this host
// through the preview channel, never spawned or restarted from here. Viewing leaves its size alone;
// the first key typed claims this pane's size (the paired-terminal rule), and leaving releases it.
import type { TerminalPreviewSnapshot } from '../../../../../../shared/terminal/replay/terminal-preview'
import type { PtyTransport } from '../pty-transport-types'

type Callbacks = Parameters<PtyTransport['attach']>[0]['callbacks']

function snapshotAnsi(snapshot: TerminalPreviewSnapshot): string {
  return `${snapshot.scrollbackAnsi ?? ''}${snapshot.data}${snapshot.pendingEscapeTailAnsi ?? ''}`
}

export function createTeammateViewPtyTransport(): PtyTransport {
  const api = window.api.terminalPreview
  let ptyId: string | null = null
  let callbacks: Callbacks = {}
  let connected = false
  let claimed = false
  let size: { cols: number; rows: number } | null = null
  let generation = 0
  let stopData: (() => void) | null = null

  const claimSize = (): void => {
    if (ptyId && claimed && size) {
      void api.fit(ptyId, size.cols, size.rows).catch(() => undefined)
    }
  }

  const open = (id: string): void => {
    const current = ++generation
    void api.connect(id, { scrollbackRows: 1000 }).then(
      ({ snapshot, replay }) => {
        if (current !== generation) {
          return
        }
        if (!snapshot) {
          callbacks.onError?.('This terminal is no longer running.')
          return
        }
        callbacks.onReplayData?.(snapshotAnsi(snapshot), {
          clearBeforeReplay: true,
          snapshotCols: snapshot.cols,
          snapshotRows: snapshot.rows,
          ...(snapshot.seq !== undefined ? { snapshotSeq: snapshot.seq } : {}),
          ...(snapshot.kittyKeyboardFlags !== undefined
            ? { kittyKeyboardFlags: snapshot.kittyKeyboardFlags }
            : {})
        })
        for (const chunk of replay) {
          callbacks.onData?.(chunk.data)
        }
        if (!connected) {
          connected = true
          callbacks.onConnect?.()
        }
      },
      () => {
        if (current === generation) {
          callbacks.onError?.('This terminal is no longer running.')
        }
      }
    )
  }

  const release = (): void => {
    generation += 1
    stopData?.()
    stopData = null
    if (ptyId) {
      void api.unsubscribe(ptyId).catch(() => undefined)
    }
    connected = false
    claimed = false
  }

  const write = (data: string): boolean => {
    if (!ptyId) {
      return false
    }
    if (!claimed) {
      claimed = true
      claimSize()
    }
    void api.input(ptyId, data).catch(() => undefined)
    return true
  }

  return {
    connect: () => {
      // Nothing starts in someone else's workspace from here.
      throw new Error('teammate_view_attach_only')
    },
    attach: ({ existingPtyId, cols, rows, callbacks: next }) => {
      release()
      ptyId = existingPtyId
      callbacks = next
      if (cols && rows) {
        size = { cols, rows }
      }
      stopData = api.onData((payload) => {
        if (payload.ptyId !== ptyId) {
          return
        }
        if (payload.type === 'resync') {
          open(payload.ptyId)
          return
        }
        callbacks.onData?.(payload.data)
        void api.ack(payload.ptyId, payload.bytes).catch(() => undefined)
      })
      open(existingPtyId)
    },
    disconnect: release,
    detach: release,
    destroy: release,
    sendInput: (data) => write(data),
    sendInputImmediate: (data) => write(data),
    resize: (cols, rows) => {
      size = { cols, rows }
      claimSize()
      return true
    },
    isConnected: () => connected,
    getPtyId: () => ptyId
  }
}
