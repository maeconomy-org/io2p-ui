import { describe, it, expect, beforeEach } from 'vitest'

import {
  localPinStore,
  type RememberedCheckpoints,
} from '@/components/integrity/checkpoint-pin'

const PAGE = 'https://ui.test'
const NODE = 'https://node-a'
const KEY = `io2p:checkpoint-pin:${NODE}`
const CP = { n: 3, treeSize: 40, logRoot: 'aa', stateRoot: 'bb' }
const MEMORY: RememberedCheckpoints = {
  log: CP,
  state: { checkpoint: { ...CP, n: 2 }, proven: true },
}
const at = (n: number): RememberedCheckpoints => ({
  log: { ...CP, n },
  state: { checkpoint: { ...CP, n }, proven: false },
})

const store = (url = NODE, storage: () => Storage = () => localStorage) =>
  localPinStore(storage, url, PAGE)

beforeEach(() => localStorage.clear())

describe('localPinStore', () => {
  it('reads back what it wrote', () => {
    expect(store().read()).toBeUndefined()
    expect(store().write(MEMORY)).toBe(true)
    expect(store().read()).toEqual(MEMORY)
  })

  it('stores only the four checkpoint fields', () => {
    const extra = { ...CP, extra: 'x' } as typeof CP
    store().write({ log: extra, state: { checkpoint: extra, proven: false } })
    expect(localStorage.getItem(KEY)).not.toContain('extra')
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
    expect(store().read()).toBeUndefined()
  })
})

describe('localPinStore: one entry per node', () => {
  it.each([
    'https://node-a/api/',
    'https://NODE-A/api',
    'https://node-a:443/api',
    'https://node-a/api?x=1',
  ])('reads %s as the same node', (url) => {
    store('https://node-a/api').write(MEMORY)
    expect(store(url).read()).toEqual(MEMORY)
  })

  it.each([
    'https://node-b/api',
    'https://node-a/other',
    'https://node-a:8443/api',
    'http://node-a/api',
  ])('keeps %s apart', (url) => {
    store('https://node-a/api').write(MEMORY)
    expect(store(url).read()).toBeUndefined()
  })

  it('reads a relative or an empty URL against the page', () => {
    store('/core/').write(MEMORY)
    expect(store(`${PAGE}/core`).read()).toEqual(MEMORY)
    store('').write(at(9))
    expect(store(PAGE).read()).toEqual(at(9))
  })

  it.each([
    ['the same spelling', 'https://node-a/api/'],
    ['the spelling without the slash', 'https://node-a/api'],
  ])('goes on from the pin of an earlier release: %s', (_label, configured) => {
    localStorage.setItem(
      'io2p:checkpoint-pin:https://node-a/api/',
      JSON.stringify(CP)
    )
    expect(store(configured).read()).toEqual({
      log: CP,
      state: { checkpoint: CP, proven: false },
    })
  })
})

describe('localPinStore: more than one tab', () => {
  it('keeps a newer checkpoint that another tab stored', () => {
    store().write(at(8))
    expect(store().write(at(5))).toBe(true)
    expect(store().read()).toEqual(at(8))
  })

  it('replaces it when the user trusts the node again', () => {
    store().write(at(8))
    store().write(at(5), { replace: true })
    expect(store().read()).toEqual(at(5))
  })
})

describe('localPinStore: a browser that cannot store', () => {
  it('says so when the storage is full, and still reads', () => {
    localStorage.setItem(KEY, JSON.stringify(CP))
    const full = {
      getItem: (key: string) => localStorage.getItem(key),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    } as unknown as Storage
    expect(store(NODE, () => full).write(at(9))).toBe(false)
    expect(store(NODE, () => full).read()?.log).toEqual(CP)
  })

  it('says so when the storage is blocked', () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    expect(store(NODE, blocked).read()).toBeUndefined()
    expect(store(NODE, blocked).write(at(9))).toBe(false)
  })
})
