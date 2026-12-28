'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import {
  sameShown,
  type PageState,
  type ShownEntity,
} from '@/components/integrity/compare-shown'
import { sameDraft, type EntityDraft } from '@/lib/entity'

function pageState(isDirty: boolean, unloaded: boolean): PageState {
  if (isDirty) return 'draft'
  return unloaded ? 'unloaded' : 'loaded'
}

interface LoadedFormOptions<T extends ShownEntity> {
  /** The newest answer of the detail read; null on a create. */
  latest: T | null
  /** When that answer arrived, so a read that brings the same data still counts as a read. */
  readAt?: number
  toDraft: (entity: T | null) => EntityDraft
  /** Loads the blank form again when another local draft is resumed. */
  blankKey?: string
}

/**
 * The form of a sheet, and the entity it was loaded from. The sheet draws both, so everything
 * else it draws, saves or verifies must come from `loaded`, never from the newest answer.
 *
 * A new answer replaces the form, also at the same version, unless the form holds unsaved changes.
 * Then both stay as they are: a save is checked against the version the user edited, and Cancel
 * brings the new answer in.
 */
export function useLoadedForm<T extends ShownEntity>({
  latest,
  readAt,
  toDraft,
  blankKey,
}: LoadedFormOptions<T>) {
  const [snapshot, setSnapshot] = useState({ entity: latest })
  const [saved, setSaved] = useState<{ readAt?: number } | null>(null)

  const current = useMemo(
    () => sameShown(snapshot.entity, latest),
    [snapshot, latest]
  )

  /**
   * `values`, not a `reset` in an effect: the row's Edit action opens the sheet in edit mode while
   * the fetch is in flight, so the inputs mount in the very commit the entity arrives, and a plain
   * reset at that point drops every registered ref. Memoised, because `values` re-syncs whenever
   * the reference changes, which would wipe the draft on every keystroke.
   *
   * No `resetOptions: { keepDirtyValues: true }`: a pending pick sits in `files` as a local draft,
   * so the refetch after an upload would keep that draft and drop the server's real file.
   */
  const values = useMemo(
    () => toDraft(snapshot.entity),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshot, blankKey]
  )
  const form = useForm<EntityDraft>({ defaultValues: values, values })
  const { isDirty } = form.formState

  const held = isDirty && !!latest && latest.id === snapshot.entity?.id
  const readAfterSave = saved !== null && saved.readAt !== readAt
  if (!held && (!current || readAfterSave)) {
    setSnapshot({ entity: latest })
    setSaved(null)
  }

  // `values` does nothing when the new answer equals the previous one, but after a save the form
  // holds what the user typed, not that answer.
  const drawn = useRef(snapshot)
  useEffect(() => {
    if (drawn.current === snapshot) return
    drawn.current = snapshot
    form.reset(values, { keepFieldsRef: true })
  }, [form, snapshot, values])

  return {
    form,
    loaded: current ? latest : snapshot.entity,
    page: pageState(isDirty, saved !== null),
    /** Unsaved changes hold back a version that is newer than the one they were made on. */
    hasNewerVersion:
      held &&
      latest.currentVersion > (snapshot.entity?.currentVersion ?? Infinity),
    /**
     * Call after a successful save: the form is the saved draft until the next read. A form that
     * changed while the save ran stays an unsaved change, because the write did not hold that.
     * With nothing sent to the node there is no new read to wait for.
     */
    markSaved: (submitted: EntityDraft, { sent }: { sent: boolean }) => {
      if (!sameDraft(submitted, form.getValues())) return
      if (!sent) {
        form.reset()
        return
      }
      setSaved({ readAt })
      form.reset(form.getValues())
    },
  }
}
