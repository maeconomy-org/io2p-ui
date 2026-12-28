import {
  resolvePropertyLabel,
  type PropertyDictionaryLocale,
} from '@/constants/property-dictionary'
import type { DraftFile, DraftProperty } from '@/lib/entity'

/** Lower case and without accents, so "cafe" finds "Café". */
const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const fileText = (file: DraftFile) => [
  file.label,
  file.fileName,
  file.reference?.url,
]

/**
 * Everything one property shows or carries, as one string: the label as the reader sees it, the
 * key, the description, each value's text and unit, and the names of the files on it.
 */
function haystack(
  property: DraftProperty,
  locale: PropertyDictionaryLocale
): string {
  const parts: Array<string | undefined> = [
    resolvePropertyLabel(property.key, property.label, locale),
    property.key,
    property.label,
    property.description,
    ...(property.files ?? []).flatMap(fileText),
    ...property.values.flatMap((value) => [
      value.data,
      value.unit,
      ...(value.files ?? []).flatMap(fileText),
    ]),
  ]
  return fold(parts.filter(Boolean).join('\n'))
}

/**
 * The properties that hold every word of `query`, in their order. A search inside one object that
 * is already loaded, so it asks the node nothing.
 */
export function filterProperties(
  properties: readonly DraftProperty[],
  query: string,
  locale: PropertyDictionaryLocale
): DraftProperty[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...properties]
  return properties.filter((property) => {
    const text = haystack(property, locale)
    return words.every((word) => text.includes(word))
  })
}
