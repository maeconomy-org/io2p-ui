import { describe, it, expect, vi } from 'vitest'
import {
  ApiError,
  type CheckpointDTO,
  type ConsistencyProofDTO,
  type EntityProofDTO,
  type EventProofDTO,
  type ObjectDTO,
} from 'io2p-client'

import {
  checkIntegrity,
  type IntegrityCheckDeps,
} from '@/components/integrity/verify-integrity'
import type {
  PinStore,
  RememberedCheckpoints,
} from '@/components/integrity/checkpoint-pin'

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

const waiting = (checkpoint: CheckpointDTO): RememberedCheckpoints => ({
  log: checkpoint,
  state: { checkpoint, proven: false },
})
const settled = (checkpoint: CheckpointDTO): RememberedCheckpoints => ({
  log: checkpoint,
  state: { checkpoint, proven: true },
})

function memoryPin(initial?: RememberedCheckpoints) {
  let value = initial
  const pin: PinStore = {
    read: () => value,
    write: vi.fn((next) => {
      value = next
      return true
    }),
  }
  return { pin, value: () => value }
}

const PROOF = {
  status: 'checkpointed',
  record: { entityType: 'object', version: 3 },
  view: { name: 'Wall' },
} as unknown as EntityProofDTO
const SHOWN = { id: 'obj-1', currentVersion: 3, name: 'Wall' } as ObjectDTO

/**
 * A node at checkpoint `current`. Every checkpoint has its own state root, as on a node with
 * regular writes; `history` replaces the finished checkpoints that the node serves.
 */
function node(
  current: CheckpointDTO,
  pin: PinStore,
  history: (n: number) => CheckpointDTO = cp
) {
  const served = (n: number) => (n === current.n ? current : history(n))
  const verify = {
    verifyEntityProof: vi.fn<IntegrityCheckDeps['verify']['verifyEntityProof']>(
      async () => ({ ok: true, checkpoint: current })
    ),
    verifyConsistency: vi.fn<IntegrityCheckDeps['verify']['verifyConsistency']>(
      async (trusted, body) =>
        same(trusted, body.from)
          ? { ok: true, checkpoint: body.to }
          : { ok: false, reason: 'untrusted-checkpoint' }
    ),
    verifyCheckpointProof: vi.fn<
      IntegrityCheckDeps['verify']['verifyCheckpointProof']
    >(async (n) => ({ ok: true, checkpoint: served(n) })),
    sameCheckpoint: same,
  }
  return {
    kind: 'object' as const,
    shown: SHOWN,
    verify,
    pin,
    fetchProof: vi.fn(async () => PROOF),
    fetchConsistency: vi.fn(
      async (from: number, to: number) =>
        ({ from: served(from), to: served(to) }) as ConsistencyProofDTO
    ),
    fetchCheckpointProof: vi.fn(
      async (_n: number, _m: number) => ({}) as EventProofDTO
    ),
  }
}

describe('checkIntegrity: the first check', () => {
  it('trusts the checkpoint, remembers it, and says that its state still waits', async () => {
    const { pin, value } = memoryPin()
    const d = node(cp(5), pin)
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'verified',
      version: 3,
      checkpoint: 5,
      since: undefined,
      confirmed: undefined,
      stateProven: false,
      remembered: true,
    })
    expect(d.verify.verifyEntityProof).toHaveBeenCalledWith('obj-1', PROOF)
    expect(d.fetchConsistency).not.toHaveBeenCalled()
    expect(value()).toEqual(waiting(cp(5)))
  })

  it('proves the state at once on an idle node, where checkpoint n - 1 has the same one', async () => {
    const { pin, value } = memoryPin()
    const d = node(cp(5), pin, (n) => cp(n, { stateRoot: 'state5' }))
    expect(await checkIntegrity(d)).toMatchObject({ stateProven: true })
    expect(d.fetchCheckpointProof).toHaveBeenCalledWith(4, 5)
    expect(value()).toEqual(settled(cp(5)))
  })

  it('asks for no checkpoint before the first one', async () => {
    const d = node(cp(1), memoryPin().pin)
    expect(await checkIntegrity(d)).toMatchObject({ stateProven: false })
    expect(d.fetchCheckpointProof).not.toHaveBeenCalled()
  })
})

describe('checkIntegrity: a node with regular writes', () => {
  it('stays verified at every checkpoint, confirms the check before, and sees a rollback', async () => {
    const { pin, value } = memoryPin()
    await checkIntegrity(node(cp(2), pin))
    for (let n = 3; n <= 8; n++) {
      expect(await checkIntegrity(node(cp(n), pin))).toEqual({
        outcome: 'verified',
        version: 3,
        checkpoint: n,
        since: n - 1,
        confirmed: n - 1,
        stateProven: false,
        remembered: true,
      })
      expect(value()).toEqual(waiting(cp(n)))
    }
    expect(await checkIntegrity(node(cp(3), pin))).toEqual({
      outcome: 'history-differs',
      remembered: 8,
      shown: 3,
    })
    expect(value()).toEqual(waiting(cp(8)))
  })

  it('asks for proofs from the remembered checkpoint to the current one', async () => {
    const d = node(cp(8), memoryPin(waiting(cp(2))).pin)
    await checkIntegrity(d)
    expect(d.fetchConsistency).toHaveBeenCalledWith(2, 8)
    expect(d.fetchCheckpointProof.mock.calls).toEqual([
      [2, 8],
      [7, 8],
    ])
    expect(d.verify.verifyCheckpointProof).toHaveBeenCalledWith(2, cp(8), {})
  })

  it('loads nothing more when the node has not moved', async () => {
    const { pin, value } = memoryPin(waiting(cp(5)))
    const d = node(cp(5), pin)
    expect(await checkIntegrity(d)).toMatchObject({
      outcome: 'verified',
      since: 5,
      stateProven: false,
    })
    expect(d.fetchConsistency).not.toHaveBeenCalled()
    expect(d.fetchCheckpointProof).not.toHaveBeenCalled()
    expect(value()).toEqual(waiting(cp(5)))
  })

  it('keeps a proven state proven', async () => {
    const d = node(cp(5), memoryPin(settled(cp(5))).pin)
    expect(await checkIntegrity(d)).toMatchObject({ stateProven: true })
  })

  it('keeps the older state waiting when the node does not prove it yet, and says which', async () => {
    const { pin, value } = memoryPin(waiting(cp(2)))
    const d = node(cp(5), pin)
    d.verify.verifyCheckpointProof.mockResolvedValue({
      ok: false,
      reason: 'not-checkpointed',
    })
    expect(await checkIntegrity(d)).toMatchObject({
      outcome: 'verified',
      confirmed: undefined,
      stateProven: false,
      stillWaits: 2,
    })
    expect(value()).toEqual({
      log: cp(5),
      state: { checkpoint: cp(2), proven: false },
    })
  })
})

describe('checkIntegrity: a history that does not continue', () => {
  const run = async (
    remembered: RememberedCheckpoints,
    change: (d: ReturnType<typeof node>) => void = () => {},
    history?: (n: number) => CheckpointDTO
  ) => {
    const { pin, value } = memoryPin(remembered)
    const d = node(cp(5), pin, history)
    change(d)
    const check = await checkIntegrity(d)
    expect(value()).toEqual(remembered)
    return check
  }

  it('sees another checkpoint under the remembered number', async () => {
    expect(await run(waiting(cp(5, { stateRoot: 'other' })))).toEqual({
      outcome: 'history-differs',
      remembered: 5,
      shown: 5,
    })
  })

  it('sees another history before the current checkpoint', async () => {
    expect(await run(waiting(cp(2, { logRoot: 'other' })))).toEqual({
      outcome: 'history-differs',
      remembered: 2,
      shown: 5,
    })
  })

  it('sees a log that does not hold the remembered one', async () => {
    const check = await run(waiting(cp(2)), (d) =>
      d.verify.verifyConsistency.mockResolvedValue({
        ok: false,
        reason: 'proof-mismatch',
      })
    )
    expect(check).toMatchObject({ outcome: 'history-differs', remembered: 2 })
  })

  it('sees that the node does not know the remembered checkpoint', async () => {
    const check = await run(waiting(cp(2)), (d) =>
      d.fetchConsistency.mockRejectedValue(
        new ApiError({ type: 'about:blank', title: 'Not Found', status: 404 })
      )
    )
    expect(check).toMatchObject({ outcome: 'history-differs', remembered: 2 })
  })

  it('sees that an earlier check used a state root that the log does not hold', async () => {
    const check = await run(
      {
        log: cp(4),
        state: { checkpoint: cp(2, { stateRoot: 'false' }), proven: false },
      },
      undefined
    )
    expect(check).toEqual({
      outcome: 'history-differs',
      remembered: 2,
      shown: 5,
    })
  })

  it('does not call a failed request another history', async () => {
    const { pin } = memoryPin(waiting(cp(2)))
    const d = node(cp(5), pin)
    d.fetchConsistency.mockRejectedValue(new Error('offline'))
    await expect(checkIntegrity(d)).rejects.toThrow('offline')
  })

  it('does not call a broken answer another history', async () => {
    const check = await run(waiting(cp(2)), (d) =>
      d.verify.verifyConsistency.mockResolvedValue({
        ok: false,
        reason: 'malformed',
      })
    )
    expect(check).toEqual({ outcome: 'failed', reason: 'malformed' })
  })

  it.each([
    ['treeSize', { treeSize: 99 }],
    ['logRoot', { logRoot: 'forged' }],
    ['stateRoot', { stateRoot: 'forged' }],
    ['n', { n: 6 }],
  ])(
    'fails when the consistency proof ends at another %s',
    async (_field, diff) => {
      const check = await run(waiting(cp(2)), (d) =>
        d.verify.verifyConsistency.mockResolvedValue({
          ok: true,
          checkpoint: { ...cp(5), ...diff },
        })
      )
      expect(check).toEqual({
        outcome: 'failed',
        reason: 'untrusted-checkpoint',
      })
    }
  )

  it.each([
    ['the waiting one', waiting(cp(2))],
    ['the one before the current', settled(cp(2))],
  ])('fails on a broken checkpoint proof for %s', async (_label, memory) => {
    const check = await run(memory, (d) =>
      d.verify.verifyCheckpointProof.mockResolvedValue({
        ok: false,
        reason: 'event-hash-mismatch',
      })
    )
    expect(check).toEqual({ outcome: 'failed', reason: 'event-hash-mismatch' })
  })
})

describe('checkIntegrity: what this browser remembers', () => {
  it('does not alarm when another tab remembers a newer checkpoint meanwhile', async () => {
    const { pin } = memoryPin(waiting(cp(2)))
    const d = node(cp(5), pin)
    d.fetchProof.mockImplementationOnce(async () => {
      pin.write(waiting(cp(7)))
      return PROOF
    })
    expect(await checkIntegrity(d)).toMatchObject({
      outcome: 'verified',
      since: 2,
    })
    expect(d.fetchProof).toHaveBeenCalledTimes(1)
  })

  it('looks a second time before it alarms on one late answer', async () => {
    const d = node(cp(5), memoryPin(waiting(cp(5))).pin)
    d.verify.verifyEntityProof.mockResolvedValueOnce({
      ok: true,
      checkpoint: cp(4),
    })
    expect(await checkIntegrity(d)).toMatchObject({ outcome: 'verified' })
    expect(d.fetchProof).toHaveBeenCalledTimes(2)
  })

  it('is still verified when the browser cannot store the checkpoint', async () => {
    const pin: PinStore = { read: () => undefined, write: () => false }
    expect(await checkIntegrity(node(cp(5), pin))).toMatchObject({
      outcome: 'verified',
      remembered: false,
    })
  })

  it('starts again from the node only when the user asks for it', async () => {
    const { pin, value } = memoryPin(settled(cp(8)))
    const d = { ...node(cp(3), pin), trustAgain: true }
    expect(await checkIntegrity(d)).toMatchObject({
      outcome: 'verified',
      checkpoint: 3,
      since: undefined,
      trustedAgain: true,
    })
    expect(pin.write).toHaveBeenCalledWith(waiting(cp(3)), { replace: true })
    expect(value()).toEqual(waiting(cp(3)))
  })

  it('does not forget when the proof does not load', async () => {
    const { pin, value } = memoryPin(settled(cp(8)))
    const d = { ...node(cp(3), pin), trustAgain: true }
    d.fetchProof.mockRejectedValue(new Error('offline'))
    await expect(checkIntegrity(d)).rejects.toThrow('offline')
    expect(value()).toEqual(settled(cp(8)))
  })
})

describe('checkIntegrity: the proof of the entity', () => {
  it('reports a broken proof and remembers nothing', async () => {
    const { pin, value } = memoryPin()
    const d = node(cp(5), pin)
    d.verify.verifyEntityProof.mockResolvedValue({
      ok: false,
      reason: 'view-mismatch',
    })
    expect(await checkIntegrity(d)).toEqual({
      outcome: 'failed',
      reason: 'view-mismatch',
    })
    expect(value()).toBeUndefined()
  })

  it('reports a version that is no longer checkpointed', async () => {
    const d = node(cp(5), memoryPin().pin)
    d.verify.verifyEntityProof.mockResolvedValue({
      ok: false,
      reason: 'not-checkpointed',
    })
    expect(await checkIntegrity(d)).toEqual({ outcome: 'not-checkpointed' })
  })

  it('names a rollback before another version on screen', async () => {
    const d = node(cp(5), memoryPin(waiting(cp(7))).pin)
    d.shown = { ...SHOWN, currentVersion: 4 }
    expect(await checkIntegrity(d)).toMatchObject({
      outcome: 'history-differs',
    })
  })
})
