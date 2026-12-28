'use client'

import { useId, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useDebouncedSearch } from '@/hooks/ui/use-debounced-search'
import { Check, ChevronsUpDown, Loader2, X } from 'lucide-react'
import { useWatch, type UseFormReturn } from 'react-hook-form'

import {
  Badge,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandMore,
  CopyButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui'
import { SEARCH_SIZE } from '@/constants'
import { PickerListError } from '@/components/list-error'
import { SearchHighlight, useShownSearch } from '@/components/search-highlight'
import {
  linkRefusalNotes,
  linkUnderRefusal,
  OwnerHint,
} from '@/components/entity-list'
import { useAuth } from '@/contexts'
import { useObjects } from '@/hooks/api/entities'
import { cn } from '@/lib/utils'
import type { EntityDraft } from '@/lib/entity'
import { SearchMinHint } from '@/components/search-min-hint'

/**
 * The object's parents. io2p models hierarchy as `parents[]` on the CHILD (a multi-parent DAG), so
 * this edits the entity being created/edited — there is no children field to write from the other
 * side.
 */
export function ParentsField({
  form,
  editing,
  parentNames,
  deletedParentIds,
  onParentPicked,
  selfId,
  movable = true,
  savedParentIds,
}: {
  form: UseFormReturn<EntityDraft>
  editing: boolean
  parentNames: Map<string, string>
  /**
   * Parents that are soft-deleted. Delete does not cascade, so this object is live while one of its
   * parents is a tombstone — an unmarked chip would read as an ordinary link to an ordinary parent.
   */
  deletedParentIds?: Set<string>
  /**
   * Report a name the picker just resolved. The OWNER holds the map: the loaded entity only knows
   * the parents it arrived with, and the sheet needs a freshly picked name after Save to say where
   * the object went.
   */
  onParentPicked?: (id: string, name: string) => void
  /** The entity being edited, so it can't be offered as its own parent (the server rejects it too). */
  selfId?: string
  /**
   * False when the viewer may edit the object but not move it: the node needs `admin` to add or
   * remove a parent, and refuses the WHOLE PATCH when it carries one, so a stray chip removal would
   * also lose the viewer's other edits. Create leaves it unset: the creator owns the new object.
   */
  movable?: boolean
  /**
   * The parents the object already has on the node. Re-adding one undoes a removal, so the net
   * diff is empty and the node checks nothing — such a row must stay choosable even when the
   * viewer may not link anything NEW under it.
   */
  savedParentIds?: string[]
}) {
  const t = useTranslations()
  // `useWatch`, NOT `form.watch` — this component does not own the `useForm`. Removing a badge
  // changes no local state, so a plain read leaves the removed parent on screen.
  const parentIds = useWatch({ control: form.control, name: 'parentIds' }) ?? []

  const nameOf = (id: string) => parentNames.get(id) ?? id
  const isDeleted = (id: string) => deletedParentIds?.has(id) ?? false

  const setParents = (next: string[]) =>
    form.setValue('parentIds', next, { shouldDirty: true })

  const remove = (id: string) => setParents(parentIds.filter((p) => p !== id))

  const toggle = (id: string, name: string) => {
    onParentPicked?.(id, name)
    setParents(
      parentIds.includes(id)
        ? parentIds.filter((p) => p !== id)
        : [...parentIds, id]
    )
  }

  const changeable = editing && movable
  const moveLockedNote = editing && !movable && (
    <p
      data-testid="parents-move-locked"
      className="text-xs text-muted-foreground"
    >
      {t('objects.detailsSheet.moveNeedsAdmin')}
    </p>
  )

  if (!changeable && parentIds.length === 0) {
    return (
      <div className="space-y-2">
        <p
          data-testid="parents-empty"
          className="text-sm text-muted-foreground"
        >
          {t('objects.detailsSheet.noParents')}
        </p>
        {moveLockedNote}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {changeable && (
        <ParentPicker
          selectedIds={parentIds}
          savedParentIds={savedParentIds}
          selfId={selfId}
          onToggle={toggle}
        />
      )}

      {parentIds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {parentIds.map((id) => (
            <Badge
              key={id}
              variant="secondary"
              data-testid={`parent-badge-${id}`}
              className={cn(
                'gap-1',
                isDeleted(id) && 'border-destructive/40 text-destructive'
              )}
            >
              {changeable ? (
                <>
                  <span className={cn(isDeleted(id) && 'line-through')}>
                    {nameOf(id)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-4 w-4"
                    aria-label={`${t('common.remove')} ${nameOf(id)}`}
                    onClick={() => remove(id)}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </>
              ) : (
                <>
                  {/* A LINK, because `/objects` lists roots only: once this object has a parent it
                      is no longer in that list, and its parent's page is where it now lives. */}
                  <Link
                    href={`/objects/${id}`}
                    data-testid={`parent-link-${id}`}
                    className={cn(
                      'underline-offset-2 hover:underline',
                      isDeleted(id) && 'line-through'
                    )}
                  >
                    {nameOf(id)}
                  </Link>
                  {isDeleted(id) && (
                    <span
                      className="text-[10px]"
                      data-testid={`parent-deleted-${id}`}
                    >
                      {t('objects.deletedBadge')}
                    </span>
                  )}
                  <CopyButton
                    text={id}
                    label={nameOf(id)}
                    className="h-4 w-4"
                    iconSize="sm"
                  />
                </>
              )}
            </Badge>
          ))}
        </div>
      )}
      {moveLockedNote}
    </div>
  )
}

function ParentPicker({
  selectedIds,
  savedParentIds,
  selfId,
  onToggle,
}: {
  selectedIds: string[]
  savedParentIds?: string[]
  selfId?: string
  onToggle: (id: string, name: string) => void
}) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const q = useDebouncedSearch(query, 'words')

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          data-testid="parent-picker"
          className="h-9 w-full justify-between font-normal text-muted-foreground"
        >
          {t('objects.parentPicker.search')}
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] p-0"
        align="start"
      >
        <ParentPickerList
          query={query}
          q={q}
          onQueryChange={setQuery}
          selectedIds={selectedIds}
          savedParentIds={savedParentIds}
          selfId={selfId}
          onToggle={onToggle}
        />
      </PopoverContent>
    </Popover>
  )
}

/** The search and its results, inside the popover content: see `ObjectPickerList`. */
function ParentPickerList({
  query,
  q,
  onQueryChange,
  selectedIds,
  savedParentIds,
  selfId,
  onToggle,
}: {
  query: string
  /** The search, debounced in the parent so its last value outlives a close. */
  q: string | undefined
  onQueryChange: (query: string) => void
  selectedIds: string[]
  savedParentIds?: string[]
  selfId?: string
  onToggle: (id: string, name: string) => void
}) {
  const t = useTranslations()
  const { userId } = useAuth()
  const hintId = useId()

  // `scope` defaults to 'mine', which would hide objects shared with the user.
  const { data, isFetching, isPlaceholderData, error } = useObjects().useList(
    { q, size: SEARCH_SIZE, page: 1, scope: 'all' },
    { keepPreviousData: true }
  )
  const shownSearch = useShownSearch(q, isPlaceholderData)

  const results = useMemo(
    () => (data?.data ?? []).filter((o) => o.id !== selfId),
    [data, selfId]
  )
  // A SELECTED row stays choosable: clicking it removes that parent, and the node checks write
  // only on a parent being added — an admin must still be able to unlink a view-only parent.
  // A SAVED one too, so that a removal can be undone.
  const refusalOf = (object: (typeof results)[number]) =>
    selectedIds.includes(object.id) || savedParentIds?.includes(object.id)
      ? null
      : linkUnderRefusal(object, userId)
  const refusalNotes = linkRefusalNotes(results.map(refusalOf))

  // The node filters server-side, so let Command show whatever came back.
  return (
    <Command shouldFilter={false}>
      <CommandInput
        placeholder={t('objects.parentPicker.search')}
        data-testid="parent-search"
        value={query}
        onValueChange={onQueryChange}
        aria-describedby={hintId}
      />
      <SearchMinHint query={query} kind="words" id={hintId} />
      <PickerListError error={error ?? null} />
      <CommandList>
        {error != null ? null : isFetching && results.length === 0 ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <CommandEmpty>{t('objects.parentPicker.noResults')}</CommandEmpty>
        )}
        <CommandGroup>
          {results.map((object) => {
            const refusal = refusalOf(object)
            return (
              <CommandItem
                key={object.id}
                value={object.id}
                data-testid={`parent-option-${object.id}`}
                disabled={!!refusal}
                onSelect={() => onToggle(object.id, object.name)}
              >
                <Check
                  className={cn(
                    'mr-2 h-4 w-4',
                    selectedIds.includes(object.id)
                      ? 'opacity-100'
                      : 'opacity-0'
                  )}
                />
                <span className="min-w-0 flex-1 truncate">
                  <SearchHighlight text={object.name} q={shownSearch} />
                </span>
                <OwnerHint
                  ownerUserId={object.createdBy}
                  ownerName={object.createdByName}
                />
                {refusal && (
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {t(refusal)}
                  </span>
                )}
              </CommandItem>
            )
          })}
        </CommandGroup>
      </CommandList>
      {/* Outside the list on purpose: cmdk never focuses a disabled row, so a screen reader
          would not reach the reason printed inside it. */}
      {refusalNotes.length > 0 && (
        <p
          data-testid="parent-picker-view-only"
          className="border-t px-3 py-2 text-xs text-muted-foreground"
        >
          {refusalNotes.map((note) => t(note)).join(' ')}
        </p>
      )}
      <CommandMore pages={[data]} capped />
    </Command>
  )
}
