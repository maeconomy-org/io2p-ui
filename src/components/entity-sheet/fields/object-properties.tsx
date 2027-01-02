'use client'

import { useState, type ComponentProps } from 'react'
import { useLocale } from 'next-intl'
import { useWatch } from 'react-hook-form'

import type { PropertyDictionaryLocale } from '@/constants/property-dictionary'

import { filterProperties } from './property-find'
import { PropertyFind } from './property-find-box'
import { PropertyFields } from './property-fields'

/**
 * An object's properties, with a box to find one in what is already loaded. Reading only: while
 * editing, every row stays where it is, because a row that vanishes under a filter is a row the
 * user can no longer reach to fix.
 */
export function ObjectProperties(
  props: Omit<ComponentProps<typeof PropertyFields>, 'find'>
) {
  const [find, setFind] = useState('')
  const locale = useLocale() as PropertyDictionaryLocale
  const all = useWatch({ control: props.form.control, name: 'properties' })
  const total = all?.length ?? 0
  const searching = !props.editing && total > 0

  return (
    <div className="space-y-3">
      {searching && (
        <PropertyFind
          value={find}
          onChange={setFind}
          shown={filterProperties(all ?? [], find, locale).length}
          total={total}
        />
      )}
      <PropertyFields {...props} find={searching ? find : undefined} />
    </div>
  )
}
