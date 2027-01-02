import { describe, it, expect } from 'vitest'
import type { ObjectDTO, ProcessDTO } from 'io2p-client'

import {
  shownDifferences,
  sameShown,
  type ShownArea,
} from '@/components/integrity/compare-shown'

const REMOVED = { deleted: true, deletedAt: 50, deletedBy: 'user-2' }

/** The authored state as io2p-core hashes it: no names, no parsed numbers, no previews. */
const objectView = () => ({
  name: 'Wall A',
  coverFileId: 'file-1',
  createdAt: 10,
  createdBy: 'user-1',
  updatedAt: 50,
  deleted: false,
  address: { city: 'Sofia', lat: 0 },
  parents: ['parent-1', 'parent-2'],
  files: [
    {
      id: 'file-1',
      kind: 'upload',
      fileName: 'wall.png',
      contentType: 'image/png',
      size: 3,
      contentSha256: 'ab',
    },
    { id: 'file-old', kind: 'upload', label: 'Before the log had names' },
    { id: 'ref-1', kind: 'reference', reference: { url: 'https://a.test' } },
  ],
  properties: [
    {
      id: 'prop-1',
      key: 'mass',
      label: 'Mass',
      values: [
        { id: 'val-1', data: '2 t', source: 'authored' },
        { id: 'val-2', data: '3 t', source: 'authored', ...REMOVED },
      ],
    },
    {
      id: 'prop-2',
      key: 'total',
      values: [
        {
          id: 'val-3',
          data: '2000',
          source: 'derived',
          provenance: {
            expression: 'a * C',
            formulaId: 'formula-1',
            evalVersion: 3,
            normVersion: 2,
            args: [
              {
                var: 'a',
                source: { kind: 'property', valueId: 'val-1' },
                value: 2000,
              },
              {
                var: 'C',
                source: {
                  kind: 'constant',
                  constantId: 'const-1',
                  version: 1,
                },
                value: 1,
              },
            ],
          },
          files: [{ id: 'file-2', kind: 'upload', fileName: 'a.pdf' }],
        },
      ],
    },
    { id: 'prop-3', key: 'old', values: [], ...REMOVED },
  ],
})

/** The same object as the detail read answers it. */
const objectShown = () => ({
  id: 'obj-1',
  currentVersion: 4,
  name: 'Wall A',
  createdAt: 10,
  createdBy: 'user-1',
  createdByName: 'Ann',
  updatedAt: 50,
  deleted: false,
  permission: 'read',
  integrity: { status: 'checkpointed', proven: { version: 4, checkpoint: 7 } },
  address: { city: 'Sofia', lat: 0 },
  parents: [
    { id: 'parent-1', name: 'Floor', deleted: false },
    { id: 'parent-2' },
  ],
  cover: {
    id: 'file-1',
    kind: 'upload',
    fileName: 'wall.png',
    thumbnailUrl: 'https://s3.test/1?X-Amz-Signature=1',
  },
  files: [
    {
      id: 'file-1',
      kind: 'upload',
      fileName: 'wall.png',
      contentType: 'image/png',
      size: 3,
      contentSha256: 'ab',
      type: 'image',
      status: 'ready',
      width: 10,
      thumbnailUrl: 'https://s3.test/1?X-Amz-Signature=1',
    },
    {
      id: 'file-old',
      kind: 'upload',
      label: 'Before the log had names',
      fileName: 'old.pdf',
      contentType: 'application/pdf',
      size: 9,
    },
    { id: 'ref-1', kind: 'reference', reference: { url: 'https://a.test' } },
  ],
  properties: [
    {
      id: 'prop-1',
      key: 'mass',
      label: 'Mass',
      values: [
        {
          id: 'val-1',
          data: '2 t',
          source: 'authored',
          num: 2000,
          unit: 'kg',
          parse: { ok: true, normVersion: 2 },
        },
        { id: 'val-2', data: '3 t', source: 'authored', num: 3000, ...REMOVED },
      ],
    },
    {
      id: 'prop-2',
      key: 'total',
      values: [
        {
          id: 'val-3',
          data: '2000',
          source: 'derived',
          num: 2000,
          unit: 'kg',
          provenance: {
            expression: 'a * C',
            formulaId: 'formula-1',
            evalVersion: 3,
            args: [
              {
                var: 'a',
                source: { kind: 'property', valueId: 'val-1' },
                value: 2000,
              },
              {
                var: 'C',
                source: {
                  kind: 'constant',
                  constantId: 'const-1',
                  version: 1,
                },
                value: 1,
              },
            ],
          },
          files: [{ id: 'file-2', kind: 'upload', fileName: 'a.pdf' }],
        },
      ],
    },
    { id: 'prop-3', key: 'old', values: [], ...REMOVED },
  ],
})

const flow = (id: string, over: object = {}) => ({
  id,
  ref: `obj-${id}`,
  ...over,
})
const quantity = {
  id: 'prop-q',
  key: 'quantity',
  values: [{ id: 'val-q', data: '5', source: 'authored' }],
}
const processView = () => ({
  name: 'Cut',
  createdAt: 1,
  createdBy: 'user-1',
  updatedAt: 2,
  deleted: false,
  properties: [],
  inputs: [flow('in', { properties: [quantity] }), flow('gone', REMOVED)],
  outputs: [flow('out')],
})
const processShown = () => ({
  id: 'proc-1',
  currentVersion: 2,
  ...processView(),
  inputs: [
    flow('in', { refName: 'Steel', properties: [quantity] }),
    flow('gone', REMOVED),
  ],
  outputs: [flow('out', { refName: 'Beam', properties: [], files: [] })],
})

type ObjectShown = ReturnType<typeof objectShown>
type ProcessShown = ReturnType<typeof processShown>
const differences = (shown: object, view: Record<string, unknown>) =>
  shownDifferences(shown as unknown as ObjectDTO | ProcessDTO, view)

describe('shownDifferences: an honest answer never alarms', () => {
  it('accepts a full object with everything the read adds or leaves out', () => {
    expect(differences(objectShown(), objectView())).toEqual([])
  })

  it('accepts a process with flow names and empty lists', () => {
    expect(differences(processShown(), processView())).toEqual([])
  })

  it.each([
    ['an absent address', undefined],
    ['an empty address', {}],
    ['a null address', null],
  ])('reads %s and an empty one as the same', (_label, address) => {
    const shown = { ...objectShown(), address }
    expect(differences(shown, { ...objectView(), address: {} })).toEqual([])
    expect(differences(shown, { ...objectView(), address: undefined })).toEqual(
      []
    )
  })

  it('reads empty text and empty lists as absent', () => {
    const shown = {
      ...objectShown(),
      description: '',
      parents: undefined,
      files: undefined,
      cover: undefined,
    }
    const view = {
      ...objectView(),
      parents: [],
      files: [],
      coverFileId: undefined,
    }
    expect(differences(shown, view)).toEqual([])
  })

  it('accepts a read that hides soft-deleted items', () => {
    const shown = objectShown()
    shown.properties = shown.properties.filter((p) => p.id !== 'prop-3')
    shown.properties[0].values = shown.properties[0].values.slice(0, 1)
    expect(differences(shown, objectView())).toEqual([])
    const process = processShown()
    process.inputs = process.inputs.slice(0, 1)
    expect(differences(process, processView())).toEqual([])
  })

  it('accepts a hidden deleted item before the shown ones, also with the same id', () => {
    const file = { id: 'file-2', kind: 'upload' }
    const shown = { ...objectShown(), files: [file] }
    for (const id of ['file-9', 'file-2']) {
      const view = {
        ...objectView(),
        files: [{ ...file, id, ...REMOVED }, file],
      }
      expect(differences(shown, view)).toEqual([])
    }
  })

  it('accepts a cover that the read dropped because its file is not ready', () => {
    const { cover: _cover, ...shown } = objectShown()
    expect(differences(shown, objectView())).toEqual([])
  })

  it('accepts an unknown address key that the read does not serve', () => {
    const view = { ...objectView(), address: { city: 'Sofia', lat: 0, zip: 1 } }
    expect(differences(objectShown(), view)).toEqual([])
  })

  it.each([
    ['a result shown in its declared unit', '2 t', 2000, 'declared'],
    ['a result with a unit from its inputs', '0.1', 0.1, 'inherited'],
    ['a very large result', '1e+21', 1e21, undefined],
    ['a formula that failed', '', undefined, undefined],
  ])('accepts %s', (_label, data, num, unitSource) => {
    const shown = objectShown()
    const [value] = shown.properties[1].values
    Object.assign(value, { data, num })
    Object.assign((value as { provenance: object }).provenance, { unitSource })
    const view = objectView()
    view.properties[1].values[0].data = data
    expect(differences(shown, view)).toEqual([])
  })

  it('accepts the same file attached twice', () => {
    const twice = { id: 'file-2', kind: 'upload' }
    const shown = { ...objectShown(), files: [twice, twice] }
    const view = { ...objectView(), files: [twice, twice] }
    expect(differences(shown, view)).toEqual([])
  })
})

describe('shownDifferences: data the proof does not hold', () => {
  const value = (s: ObjectShown, p = 0, v = 0) => s.properties[p].values[v]
  const formula = (s: ObjectShown) =>
    (
      value(s, 1) as unknown as {
        provenance: {
          expression: string
          args: { value: number; source: { valueId?: string } }[]
          error?: object
        }
      }
    ).provenance

  it.each<[string, ShownArea, (s: ObjectShown) => void]>([
    ['another name', 'name', (s) => void (s.name = 'Wall B')],
    [
      'an added description',
      'description',
      (s) => void Object.assign(s, { description: 'x' }),
    ],
    ['another city', 'address', (s) => void (s.address.city = 'Varna')],
    ['another latitude', 'address', (s) => void (s.address.lat = 1)],
    ['a hidden parent', 'parents', (s) => void s.parents.pop()],
    [
      'an added parent',
      'parents',
      (s) => void s.parents.push({ id: 'parent-3' }),
    ],
    [
      'a parent in place of another',
      'parents',
      (s) => void (s.parents[1] = { id: 'parent-1' }),
    ],
    ['another cover', 'cover', (s) => void (s.cover.id = 'file-9')],
    ['another value', 'properties', (s) => void (value(s).data = '9 t')],
    [
      'a typed value shown as calculated',
      'properties',
      (s) => void (value(s).source = 'derived'),
    ],
    [
      'another property key',
      'properties',
      (s) => void (s.properties[0].key = 'volume'),
    ],
    [
      'another property label',
      'properties',
      (s) => void (s.properties[0].label = 'Volume'),
    ],
    ['a hidden live property', 'properties', (s) => void s.properties.shift()],
    [
      'an added value',
      'properties',
      (s) =>
        void (s.properties[0].values as object[]).push({
          ...value(s),
          id: 'val-9',
        }),
    ],
    [
      'a live value shown as deleted',
      'properties',
      (s) => void Object.assign(value(s), REMOVED),
    ],
    [
      'a deleted value shown as live',
      'properties',
      (s) => void Object.assign(value(s, 0, 1), { deleted: false }),
    ],
    [
      'another formula',
      'properties',
      (s) => void (formula(s).expression = 'a + C'),
    ],
    [
      'another number for a formula result',
      'properties',
      (s) => void Object.assign(value(s, 1), { num: 5 }),
    ],
    [
      'another formula input',
      'properties',
      (s) => void (formula(s).args[0].value = 1),
    ],
    [
      'another formula source',
      'properties',
      (s) => void (formula(s).args[0].source.valueId = 'val-2'),
    ],
    ['a hidden formula input', 'properties', (s) => void formula(s).args.pop()],
    [
      'an added formula error',
      'properties',
      (s) => void (formula(s).error = { code: 'domain' }),
    ],
    ['another file name', 'files', (s) => void (s.files[0].fileName = 'x.png')],
    [
      'another file hash',
      'files',
      (s) => void (s.files[0].contentSha256 = 'c'),
    ],
    [
      'a hidden file name',
      'files',
      (s) => void Object.assign(s.files[0], { fileName: undefined }),
    ],
    [
      'a hidden file hash',
      'files',
      (s) => void Object.assign(s.files[0], { contentSha256: undefined }),
    ],
    ['files in another order', 'files', (s) => void s.files.reverse()],
    [
      'properties in another order',
      'properties',
      (s) => void s.properties.reverse(),
    ],
    ['parents in another order', 'parents', (s) => void s.parents.reverse()],
    ['another file label', 'files', (s) => void (s.files[1].label = 'x')],
    [
      'another link',
      'files',
      (s) => void (s.files[2].reference = { url: 'https://b.test' }),
    ],
    ['a hidden file', 'files', (s) => void s.files.pop()],
    ['another author', 'history', (s) => void (s.createdBy = 'user-9')],
    ['another change time', 'history', (s) => void (s.updatedAt = 51)],
    [
      'a live object shown as deleted',
      'history',
      (s) => void (s.deleted = true),
    ],
  ])('names %s', (_label, area, change) => {
    const shown = objectShown()
    change(shown)
    expect(differences(shown, objectView())).toEqual([area])
  })

  it.each<[string, ShownArea, (s: ProcessShown) => void]>([
    ['another input', 'inputs', (s) => void (s.inputs[0].ref = 'obj-9')],
    ['a hidden output', 'outputs', (s) => void s.outputs.pop()],
    [
      'an added output file',
      'outputs',
      (s) =>
        void Object.assign(s.outputs[0], {
          files: [{ id: 'file-9', kind: 'upload' }],
        }),
    ],
    [
      'another quantity',
      'inputs',
      (s) =>
        void Object.assign(s.inputs[0], {
          properties: [
            { ...quantity, values: [{ ...quantity.values[0], data: '6' }] },
          ],
        }),
    ],
    [
      'a removed input shown as live',
      'inputs',
      (s) => void Object.assign(s.inputs[1], { deleted: undefined }),
    ],
  ])('names %s in a process', (_label, area, change) => {
    const shown = processShown()
    change(shown)
    expect(differences(shown, processView())).toEqual([area])
  })
})

describe('sameShown', () => {
  const same = (shown: object | null) =>
    sameShown(objectShown() as unknown as ObjectDTO, shown as ObjectDTO | null)

  it('is true when only the short-lived links are new', () => {
    const later = objectShown()
    later.cover.thumbnailUrl = 'https://s3.test/1?X-Amz-Signature=2'
    later.files[0].thumbnailUrl = 'https://s3.test/1?X-Amz-Signature=2'
    expect(same(later)).toBe(true)
  })

  it('is false for other data, another version and no data', () => {
    expect(same({ ...objectShown(), name: 'B' })).toBe(false)
    expect(same({ ...objectShown(), currentVersion: 5 })).toBe(false)
    expect(same(null)).toBe(false)
    expect(sameShown(null, null)).toBe(true)
  })
})
