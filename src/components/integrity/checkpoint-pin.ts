import type { CheckpointDTO } from 'io2p-client'

export interface PinStore {
  read(): CheckpointDTO | undefined
  write(checkpoint: CheckpointDTO): void
}

const KEY_PREFIX = 'io2p:checkpoint-pin:'

function isCheckpoint(value: unknown): value is CheckpointDTO {
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  return (
    Number.isInteger(c.n) &&
    Number.isInteger(c.treeSize) &&
    typeof c.logRoot === 'string' &&
    typeof c.stateRoot === 'string'
  )
}

/** One pin per node origin, as two nodes number checkpoints apart. Bad data reads as no pin. */
export function localPinStore(storage: Storage, origin: string): PinStore {
  const key = KEY_PREFIX + origin
  return {
    read() {
      try {
        const parsed: unknown = JSON.parse(storage.getItem(key) ?? 'null')
        return isCheckpoint(parsed) ? parsed : undefined
      } catch {
        return undefined
      }
    },
    write(checkpoint) {
      const { n, treeSize, logRoot, stateRoot } = checkpoint
      storage.setItem(key, JSON.stringify({ n, treeSize, logRoot, stateRoot }))
    },
  }
}
