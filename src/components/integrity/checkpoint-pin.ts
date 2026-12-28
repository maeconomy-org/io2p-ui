import type { CheckpointDTO } from 'io2p-client'

import { normalNodeUrl } from './node-url'

/** What this browser knows about one node from its earlier checks. */
export interface RememberedCheckpoints {
  /** The newest checkpoint whose log is proven to extend every checkpoint seen before. */
  log: CheckpointDTO
  /**
   * The checkpoint whose state root a check used. Its own event falls in the NEXT log tree, so it
   * waits (`proven: false`) until a check at a later checkpoint proves that event.
   */
  state: { checkpoint: CheckpointDTO; proven: boolean }
}

export interface PinStore {
  read(): RememberedCheckpoints | undefined
  /**
   * False when the browser cannot store it. A newer checkpoint that another tab stored in the
   * meantime stays, unless `replace` forgets what was there.
   */
  write(next: RememberedCheckpoints, options?: { replace?: boolean }): boolean
}

const KEY_PREFIX = 'io2p:checkpoint-pin:'

type Fields = Record<string, unknown>

const fieldsOf = (value: unknown): Fields =>
  value !== null && typeof value === 'object' ? (value as Fields) : {}

function isCheckpoint(value: unknown): value is CheckpointDTO {
  const c = fieldsOf(value)
  return (
    Number.isInteger(c.n) &&
    Number.isInteger(c.treeSize) &&
    typeof c.logRoot === 'string' &&
    typeof c.stateRoot === 'string'
  )
}

function parse(value: unknown): RememberedCheckpoints | undefined {
  // A pin of an earlier release is one bare checkpoint. Nothing proved its state root.
  if (isCheckpoint(value)) {
    return { log: value, state: { checkpoint: value, proven: false } }
  }
  const { log, state } = fieldsOf(value)
  const { checkpoint, proven } = fieldsOf(state)
  return isCheckpoint(log) && isCheckpoint(checkpoint)
    ? { log, state: { checkpoint, proven: proven === true } }
    : undefined
}

const pick = ({ n, treeSize, logRoot, stateRoot }: CheckpointDTO) => ({
  n,
  treeSize,
  logRoot,
  stateRoot,
})

/**
 * One entry per node URL, as two nodes number checkpoints apart. Bad data reads as none.
 *
 * `storage` is a function because a browser that blocks storage throws on the property itself.
 */
export function localPinStore(
  storage: () => Storage,
  nodeUrl: string,
  page: string
): PinStore {
  const key = KEY_PREFIX + normalNodeUrl(nodeUrl, page)
  // An earlier release used the URL as it was configured, with or without the last slash.
  const keys = [key, KEY_PREFIX + nodeUrl, `${key}/`]

  const read = () => {
    for (const candidate of keys) {
      try {
        const found = parse(JSON.parse(storage().getItem(candidate) ?? 'null'))
        if (found) return found
      } catch {
        continue
      }
    }
    return undefined
  }

  return {
    read,
    write({ log, state }, { replace = false } = {}) {
      const stored = read()
      if (!replace && stored && stored.log.n > log.n) return true
      try {
        storage().setItem(
          key,
          JSON.stringify({
            log: pick(log),
            state: {
              checkpoint: pick(state.checkpoint),
              proven: state.proven,
            },
          })
        )
        return true
      } catch {
        return false
      }
    },
  }
}
