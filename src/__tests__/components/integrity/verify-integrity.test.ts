import { describe, it, expect, vi } from 'vitest'
import type {
  CheckpointDTO,
  ConsistencyProofDTO,
  EntityProofDTO,
  EventProofDTO,
  ObjectDTO,
} from 'io2p-client'

import {
  checkIntegrity,
  type IntegrityCheckDeps,
} from '@/components/integrity/verify-integrity'
import type { PinStore } from '@/components/integrity/checkpoint-pin'

const cp = (n: number, over: Partial<CheckpointDTO> = {}): CheckpointDTO => ({
  n,
  treeSize: n * 10,
  logRoot: `log${n}`,
  stateRoot: `state${n}`,
  ...over,
})

const same = (a: CheckpointDTO, b: CheckpointDTO) =>
  a.n === b.n &&
  a.treeSize === b.treeSize &&
  a.logRoot === b.logRoot &&
  a.stateRoot === b.stateRoot

function memoryPin(initial?: CheckpointDTO): PinStore & {
  value: () => CheckpointDTO | undefined
} {
  let value = initial
  return {
    read: () => value,
    write: (c) => {
      value = c
    },
    value: () => value,
  }
}

const PROOF = {
  status: 'checkpointed',
  record: { entityType: 'object', version: 3 },
  view: { name: 'Wall' },
} as unknown as EntityProofDTO
const SHOWN = { id: 'obj-1', currentVersion: 3, name: 'Wall' } as ObjectDTO
const CONSISTENCY = { kind: 'consistency' } as unknown as ConsistencyProofDTO
const CP_PROOF = { kind: 'checkpoint' } as unknown as EventProofDTO

function deps(
  over: Partial<IntegrityCheckDeps['verify']> & {
    pin?: PinStore
    current?: CheckpointDTO
  } = {}
) {
  const current = over.current ?? cp(5)
  const verify: IntegrityCheckDeps['verify'] = {
    verifyEntityProof: vi.fn(async () => ({
      ok: true as const,
      checkpoint: current,
    })),
    verifyConsistency: vi.fn(async () => ({
      ok: true as const,
      checkpoint: { ...current, stateRoot: 'unproven' },
    })),
    verifyCheckpointProof: vi.fn(async (n: number) => ({
      ok: true as const,
      checkpoint: cp(n, { stateRoot: current.stateRoot }),
    })),
    sameCheckpoint: vi.fn(same),
    ...over,
  }
  const d = {
    kind: 'object' as const,
    shown: SHOWN,
    verify,
    pin: over.pin ?? memoryPin(),
    fetchProof: vi.fn(async () => PROOF),
    fetchConsistency: vi.fn(async () => CONSISTENCY),
    fetchCheckpointProof: vi.fn(async () => CP_PROOF),
  }
  return d
}

describe('checkIntegrity', () => {
  it('pins the checkpoint on the first check in a browser', async () => {
    const pin = memoryPin()
    const d = deps({ pin })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'verified',
      checkpoint: cp(5),
      firstUse: true,
    })
    expect(d.verify.verifyEntityProof).toHaveBeenCalledWith('obj-1', PROOF)
    expect(pin.value()).toEqual(cp(5))
    expect(d.fetchConsistency).not.toHaveBeenCalled()
  })

  it('verifies against the pin when the node has not moved', async () => {
    const d = deps({ pin: memoryPin(cp(5)) })
    expect(await checkIntegrity(d)).toMatchObject({
      outcome: 'verified',
      firstUse: false,
    })
    expect(d.fetchConsistency).not.toHaveBeenCalled()
  })

  it('fails when the node shows another checkpoint under the pinned number', async () => {
    const pin = memoryPin(cp(5, { stateRoot: 'other' }))
    expect(await checkIntegrity(deps({ pin }))).toEqual({
      outcome: 'failed',
      reason: 'untrusted-checkpoint',
    })
    expect(pin.value()?.stateRoot).toBe('other')
  })

  it('fails when the node answers with a checkpoint older than the pin', async () => {
    const pin = memoryPin(cp(7))
    expect(await checkIntegrity(deps({ pin }))).toEqual({
      outcome: 'failed',
      reason: 'untrusted-checkpoint',
    })
    expect(pin.value()).toEqual(cp(7))
  })

  it('moves the pin forward when the log extends it and the state root is proven', async () => {
    const pin = memoryPin(cp(2))
    const d = deps({ pin })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'verified',
      checkpoint: cp(5),
      firstUse: false,
    })
    expect(d.fetchConsistency).toHaveBeenCalledWith(2, 5)
    expect(d.verify.verifyConsistency).toHaveBeenCalledWith(cp(2), CONSISTENCY)
    expect(d.fetchCheckpointProof).toHaveBeenCalledWith(4, 5)
    expect(d.verify.verifyCheckpointProof).toHaveBeenCalledWith(
      4,
      { ...cp(5), stateRoot: 'unproven' },
      CP_PROOF
    )
    expect(pin.value()).toEqual(cp(5))
  })

  it('fails and keeps the pin when the log does not extend it', async () => {
    const pin = memoryPin(cp(2))
    const d = deps({
      pin,
      verifyConsistency: vi.fn(async () => ({
        ok: false as const,
        reason: 'proof-mismatch' as const,
      })),
    })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'failed',
      reason: 'proof-mismatch',
    })
    expect(pin.value()).toEqual(cp(2))
    expect(d.fetchCheckpointProof).not.toHaveBeenCalled()
  })

  it.each([
    ['treeSize', { treeSize: 99 }],
    ['logRoot', { logRoot: 'forged' }],
    ['n', { n: 6 }],
  ])(
    'fails when the consistency target differs from the proof checkpoint in %s',
    async (_field, diff) => {
      const pin = memoryPin(cp(2))
      const d = deps({
        pin,
        verifyConsistency: vi.fn(async () => ({
          ok: true as const,
          checkpoint: { ...cp(5), ...diff },
        })),
      })
      expect(await checkIntegrity(d)).toEqual({
        outcome: 'failed',
        reason: 'untrusted-checkpoint',
      })
      expect(pin.value()).toEqual(cp(2))
    }
  )

  it('waits, without moving the pin, when the state changed after the previous checkpoint', async () => {
    const pin = memoryPin(cp(2))
    const d = deps({
      pin,
      verifyCheckpointProof: vi.fn(async () => ({
        ok: true as const,
        checkpoint: cp(4),
      })),
    })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'state-pending',
      checkpoint: cp(5),
    })
    expect(pin.value()).toEqual(cp(2))
  })

  it('waits when no later checkpoint covers the previous one yet', async () => {
    const pin = memoryPin(cp(2))
    const d = deps({
      pin,
      verifyCheckpointProof: vi.fn(async () => ({
        ok: false as const,
        reason: 'not-checkpointed' as const,
      })),
    })
    expect(await checkIntegrity(d)).toMatchObject({ outcome: 'state-pending' })
    expect(pin.value()).toEqual(cp(2))
  })

  it('fails when the checkpoint proof is broken', async () => {
    const pin = memoryPin(cp(2))
    const d = deps({
      pin,
      verifyCheckpointProof: vi.fn(async () => ({
        ok: false as const,
        reason: 'event-hash-mismatch' as const,
      })),
    })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'failed',
      reason: 'event-hash-mismatch',
    })
    expect(pin.value()).toEqual(cp(2))
  })

  it('reports a broken entity proof and pins nothing', async () => {
    const pin = memoryPin()
    const d = deps({
      pin,
      verifyEntityProof: vi.fn(async () => ({
        ok: false as const,
        reason: 'view-mismatch' as const,
      })),
    })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'failed',
      reason: 'view-mismatch',
    })
    expect(pin.value()).toBeUndefined()
  })

  it('reports a version that is no longer checkpointed', async () => {
    const d = deps({
      verifyEntityProof: vi.fn(async () => ({
        ok: false as const,
        reason: 'not-checkpointed' as const,
      })),
    })
    expect(await checkIntegrity(d)).toEqual({ outcome: 'not-checkpointed' })
  })
})
