import type { CheckpointDTO } from 'io2p-client'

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
  write(next: RememberedCheckpoints): void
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

/** One entry per node origin, as two nodes number checkpoints apart. Bad data reads as none. */
export function localPinStore(storage: Storage, origin: string): PinStore {
  const key = KEY_PREFIX + origin
  return {
    read() {
      try {
        return parse(JSON.parse(storage.getItem(key) ?? 'null'))
      } catch {
        return undefined
      }
    },
    write({ log, state }) {
      storage.setItem(
        key,
        JSON.stringify({
          log: pick(log),
          state: {
            checkpoint: pick(state.checkpoint),
            proven: state.proven,
          },
        })
      )
    },
  }
}
