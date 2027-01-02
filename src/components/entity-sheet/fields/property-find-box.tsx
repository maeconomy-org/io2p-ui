'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'

import { Input, Label } from '@/components/ui'

/** The search box above one object's properties. The answer is spoken, not only shown. */
export function PropertyFind({
  value,
  onChange,
  shown,
  total,
}: {
  value: string
  onChange: (value: string) => void
  shown: number
  total: number
}) {
  const t = useTranslations()
  const id = useId()
  const searching = value.trim() !== ''

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="sr-only">
        {t('objects.find.label')}
      </Label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
        />
        <Input
          id={id}
          type="search"
          data-testid="property-find"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t('objects.find.placeholder')}
          className="h-9 pl-8"
          autoComplete="off"
        />
      </div>
      <p
        role="status"
        aria-live="polite"
        data-testid="property-find-status"
        className="text-xs text-muted-foreground"
      >
        {searching
          ? shown === 0
            ? t('objects.find.none')
            : t('objects.find.count', { shown, total })
          : null}
      </p>
    </div>
  )
}
