import { describe, it, expect } from 'vitest'

import { filterProperties } from '@/components/entity-sheet/fields/property-find'
import type { DraftProperty } from '@/lib/entity'

const props: DraftProperty[] = [
  {
    key: 'weight',
    label: 'Weight',
    values: [{ data: '10 t' }],
  },
  {
    key: 'supplier',
    label: 'Supplier',
    description: 'Who delivers the bricks',
    values: [{ data: 'Van der Berg B.V.' }, { data: 'Café Zoë' }],
  },
  {
    key: 'photos',
    label: 'Photos',
    values: [
      {
        data: '',
        files: [
          { _localId: '1', kind: 'upload', fileName: 'Facade-north.jpg' },
        ],
      },
    ],
    files: [{ _localId: '2', kind: 'reference', label: 'Datasheet' }],
  },
]

const keys = (query: string, locale: 'en' | 'nl' = 'en') =>
  filterProperties(props, query, locale).map((p) => p.key)

describe('filterProperties', () => {
  it('keeps everything for an empty or blank query', () => {
    expect(keys('')).toEqual(['weight', 'supplier', 'photos'])
    expect(keys('   ')).toEqual(['weight', 'supplier', 'photos'])
  })

  it('finds a property by its label, ignoring case', () => {
    expect(keys('WEIGHT')).toEqual(['weight'])
  })

  it('finds a property by what a value says', () => {
    expect(keys('berg')).toEqual(['supplier'])
    expect(keys('10 t')).toEqual(['weight'])
  })

  it('finds a property by its description', () => {
    expect(keys('bricks')).toEqual(['supplier'])
  })

  it('finds a property by the name or label of a file on it or on a value', () => {
    expect(keys('facade')).toEqual(['photos'])
    expect(keys('datasheet')).toEqual(['photos'])
  })

  it('ignores accents on both sides', () => {
    expect(keys('cafe zoe')).toEqual(['supplier'])
    expect(keys('café')).toEqual(['supplier'])
  })

  it('needs every word to match somewhere in the same property', () => {
    expect(keys('supplier berg')).toEqual(['supplier'])
    expect(keys('supplier weight')).toEqual([])
  })

  it('matches the label the reader sees in their language', () => {
    const dictionary: DraftProperty[] = [
      { key: 'width', label: 'Width', values: [{ data: '2 m' }] },
    ]
    expect(filterProperties(dictionary, 'breedte', 'nl')).toHaveLength(1)
    expect(filterProperties(dictionary, 'breedte', 'en')).toHaveLength(0)
  })

  it('finds nothing for text that is nowhere', () => {
    expect(keys('zzz')).toEqual([])
  })
})
