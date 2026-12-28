import { describe, it, expect, beforeEach } from 'vitest'

import {
  localPinStore,
  type RememberedCheckpoints,
} from '@/components/integrity/checkpoint-pin'

const KEY = 'io2p:checkpoint-pin:https://node-a'
const CP = { n: 3, treeSize: 40, logRoot: 'aa', stateRoot: 'bb' }
const MEMORY: RememberedCheckpoints = {
  log: CP,
  state: { checkpoint: { ...CP, n: 2 }, proven: true },
}

describe('localPinStore', () => {
  beforeEach(() => localStorage.clear())

  it('reads back what it wrote', () => {
    const pin = localPinStore(localStorage, 'https://node-a')
    expect(pin.read()).toBeUndefined()
    pin.write(MEMORY)
    expect(pin.read()).toEqual(MEMORY)
  })

  it('keeps one entry per node origin', () => {
    localPinStore(localStorage, 'https://node-a').write(MEMORY)
    expect(localPinStore(localStorage, 'https://node-b').read()).toBeUndefined()
  })

  it('stores only the four checkpoint fields', () => {
    const extra = { ...CP, extra: 'x' } as typeof CP
    localPinStore(localStorage, 'https://node-a').write({
      log: extra,
      state: { checkpoint: extra, proven: false },
    })
    expect(localStorage.getItem(KEY)).not.toContain('extra')
  })

  it('reads the pin of an earlier release as a checkpoint whose state waits', () => {
    localStorage.setItem(KEY, JSON.stringify(CP))
    expect(localPinStore(localStorage, 'https://node-a').read()).toEqual({
      log: CP,
      state: { checkpoint: CP, proven: false },
    })
  })

  it.each([
    ['not JSON', '{'],
    ['a missing root', JSON.stringify({ n: 3, treeSize: 40, logRoot: 'aa' })],
    ['a fractional n', JSON.stringify({ ...CP, n: 1.5 })],
    ['a missing state', JSON.stringify({ log: CP })],
    [
      'a broken log',
      JSON.stringify({ ...MEMORY, log: { ...CP, logRoot: null } }),
    ],
    ['null', 'null'],
  ])('reads %s as nothing remembered', (_label, value) => {
    localStorage.setItem(KEY, value)
    expect(localPinStore(localStorage, 'https://node-a').read()).toBeUndefined()
  })
})
