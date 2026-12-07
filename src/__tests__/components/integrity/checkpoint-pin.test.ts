import { describe, it, expect, beforeEach } from 'vitest'

import { localPinStore } from '@/components/integrity/checkpoint-pin'

const CP = { n: 3, treeSize: 40, logRoot: 'aa', stateRoot: 'bb' }

describe('localPinStore', () => {
  beforeEach(() => localStorage.clear())

  it('reads back what it wrote', () => {
    const pin = localPinStore(localStorage, 'https://node-a')
    expect(pin.read()).toBeUndefined()
    pin.write(CP)
    expect(pin.read()).toEqual(CP)
  })

  it('keeps one pin per node origin', () => {
    localPinStore(localStorage, 'https://node-a').write(CP)
    expect(localPinStore(localStorage, 'https://node-b').read()).toBeUndefined()
  })

  it('stores only the four checkpoint fields', () => {
    const pin = localPinStore(localStorage, 'https://node-a')
    pin.write({ ...CP, extra: 'x' } as typeof CP)
    expect(pin.read()).toEqual(CP)
  })

  it.each([
    ['not JSON', '{'],
    ['a missing root', JSON.stringify({ n: 3, treeSize: 40, logRoot: 'aa' })],
    ['a fractional n', JSON.stringify({ ...CP, n: 1.5 })],
    ['null', 'null'],
  ])('reads %s as no pin', (_label, raw) => {
    localStorage.setItem('io2p:checkpoint-pin:https://node-a', raw)
    expect(localPinStore(localStorage, 'https://node-a').read()).toBeUndefined()
  })
})
