import type { ObjectDTO, ProcessDTO } from 'io2p-client'

export type ShownEntity = ObjectDTO | ProcessDTO

/**
 * What the page holds beside the loaded entity: nothing more, unsaved changes, or a save that no
 * read has brought back yet. A check covers the loaded entity only.
 */
export type PageState = 'loaded' | 'draft' | 'unloaded'

/** The parts of an entity a check can name when they differ. */
export type ShownArea =
  | 'name'
  | 'description'
  | 'address'
  | 'parents'
  | 'cover'
  | 'properties'
  | 'files'
  | 'inputs'
  | 'outputs'
  | 'history'

type Raw = Record<string, unknown>
type Same = (shown: Raw, proven: Raw) => boolean

const SOFT_DELETE = ['deleted', 'deletedAt', 'deletedBy']
const ADDRESS = [
  'street',
  'houseNumber',
  'postalCode',
  'city',
  'country',
  'state',
  'district',
  'fullAddress',
  'lat',
  'lng',
]

const raw = (value: unknown): Raw =>
  value !== null && typeof value === 'object' ? (value as Raw) : {}

const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.map(raw) : []

/** Absent, null, an empty text and a `false` flag mean the same in the data and in the proof. */
const present = (value: unknown): unknown =>
  value === null || value === '' || value === false ? undefined : value

const sameFields = (shown: Raw, proven: Raw, keys: readonly string[]) =>
  keys.every((key) => present(shown[key]) === present(proven[key]))

/** For a field that only one side can hold in an honest answer. */
const agreeWhenBoth = (shown: unknown, proven: unknown) =>
  present(shown) === undefined ||
  present(proven) === undefined ||
  shown === proven

/** An item the proof holds but the page does not is fine only when it is soft-deleted. */
function sameItems(shown: unknown, proven: unknown, same: Same): boolean {
  const rest = list(proven)
  for (const item of list(shown)) {
    const at = rest.findIndex((other) => other.id === item.id)
    if (at < 0 || !same(item, rest[at])) return false
    rest.splice(at, 1)
  }
  return rest.every((item) => item.deleted === true)
}

const sameFile: Same = (shown, proven) =>
  sameFields(shown, proven, ['kind', 'label', ...SOFT_DELETE]) &&
  sameFields(raw(shown.reference), raw(proven.reference), ['url']) &&
  // The read fills these from the files store: absent there while an upload is not ready, absent
  // in the proof when the file was attached before the log recorded them.
  ['fileName', 'contentType', 'size', 'contentSha256'].every((key) =>
    agreeWhenBoth(shown[key], proven[key])
  )

const sameArg: Same = (shown, proven) =>
  sameFields(shown, proven, ['var', 'value']) &&
  sameFields(raw(shown.source), raw(proven.source), [
    'kind',
    'valueId',
    'constantId',
    'version',
  ])

const sameFormula: Same = (shown, proven) => {
  const shownArgs = list(shown.args)
  const provenArgs = list(proven.args)
  return (
    sameFields(shown, proven, ['expression', 'formulaId']) &&
    sameFields(raw(shown.error), raw(proven.error), ['code']) &&
    shownArgs.length === provenArgs.length &&
    shownArgs.every((arg, i) => sameArg(arg, provenArgs[i]))
  )
}

/**
 * The page draws a formula result from `num`, which no proof holds. Without a declared unit the
 * node writes the same number as `data`, which the proof does hold.
 */
const sameResult = (shown: Raw) =>
  shown.source !== 'derived' ||
  shown.num === undefined ||
  raw(shown.provenance).unitSource === 'declared' ||
  String(shown.num) === shown.data

const sameValue: Same = (shown, proven) =>
  sameFields(shown, proven, ['data', 'source', ...SOFT_DELETE]) &&
  sameResult(shown) &&
  sameFormula(raw(shown.provenance), raw(proven.provenance)) &&
  sameItems(shown.files, proven.files, sameFile)

const sameProperty: Same = (shown, proven) =>
  sameFields(shown, proven, ['key', 'label', 'description', ...SOFT_DELETE]) &&
  sameItems(shown.values, proven.values, sameValue) &&
  sameItems(shown.files, proven.files, sameFile)

const sameFlow: Same = (shown, proven) =>
  sameFields(shown, proven, ['ref', ...SOFT_DELETE]) &&
  sameItems(shown.properties, proven.properties, sameProperty) &&
  sameItems(shown.files, proven.files, sameFile)

function sameParents(shown: unknown, proven: unknown): boolean {
  const ids = list(shown).map((parent) => parent.id)
  const others: unknown[] = Array.isArray(proven) ? proven : []
  return (
    ids.every((id) => others.includes(id)) &&
    others.every((id) => ids.includes(id))
  )
}

const AREAS: Record<ShownArea, Same> = {
  name: (shown, proven) => sameFields(shown, proven, ['name']),
  description: (shown, proven) => sameFields(shown, proven, ['description']),
  address: (shown, proven) =>
    sameFields(raw(shown.address), raw(proven.address), ADDRESS),
  parents: (shown, proven) => sameParents(shown.parents, proven.parents),
  // The read drops a cover it cannot show, so only a cover that is shown can be wrong.
  cover: (shown, proven) =>
    !shown.cover || raw(shown.cover).id === proven.coverFileId,
  properties: (shown, proven) =>
    sameItems(shown.properties, proven.properties, sameProperty),
  files: (shown, proven) => sameItems(shown.files, proven.files, sameFile),
  inputs: (shown, proven) => sameItems(shown.inputs, proven.inputs, sameFlow),
  outputs: (shown, proven) =>
    sameItems(shown.outputs, proven.outputs, sameFlow),
  history: (shown, proven) =>
    sameFields(shown, proven, [
      'createdAt',
      'createdBy',
      'updatedAt',
      ...SOFT_DELETE,
    ]),
}

/** The areas where the entity on screen is not the entity in a proven `view` of the same version. */
export function shownDifferences(
  shown: ShownEntity,
  view: Record<string, unknown>
): ShownArea[] {
  return (Object.keys(AREAS) as ShownArea[]).filter(
    (area) => !AREAS[area](shown as unknown as Raw, view)
  )
}

/** New on every read of unchanged data, so they must not end a result. */
const VOLATILE = new Set(['thumbnailUrl', 'downloadUrl', 'integrity'])

const print = (shown: ShownEntity) =>
  JSON.stringify(shown, (key, value: unknown) =>
    VOLATILE.has(key) ? undefined : value
  )

/** Whether two reads hold the same data for a user. */
export function sameShown(
  a: ShownEntity | null | undefined,
  b: ShownEntity | null | undefined
): boolean {
  return a === b || (!!a && !!b && print(a) === print(b))
}
