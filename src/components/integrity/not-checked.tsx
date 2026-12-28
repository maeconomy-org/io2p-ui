'use client'

import { useTranslations } from 'next-intl'
import { ChevronRight } from 'lucide-react'

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui'

/** What the page shows beside the authored data: no proof holds it, or it cannot be compared. */
const NOT_CHECKED = [
  'totals',
  'numbers',
  'results',
  'names',
  'files',
  'hidden',
  'access',
  'relations',
] as const

export function NotChecked({ hasDraft }: { hasDraft: boolean }) {
  const t = useTranslations('integrity.notChecked')
  const items = hasDraft ? (['draft', ...NOT_CHECKED] as const) : NOT_CHECKED

  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="group -ml-2 h-7 gap-1 px-2 text-xs text-muted-foreground"
          data-testid="integrity-not-checked"
        >
          <ChevronRight
            className="size-3.5 motion-safe:transition-transform group-data-[state=open]:rotate-90"
            aria-hidden
          />
          {t('title')}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {items.map((item) => (
            <li key={item}>{t(item)}</li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}
