'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { ObjectDTO } from 'io2p-client'

import { useObjects } from '@/hooks/api/entities'
import { useIomClient } from '@/lib/io2p'
import {
  editErrorMessage,
  iomStatus,
  isIdempotencyKeyReused,
  isWriteConflict,
  saveErrorMessage,
} from '@/lib/io2p-errors'
import { logger } from '@/lib/observability/logger'
import { queryKeys } from '@/lib/query-keys'
import {
  type EntityDraft,
  dtoToDraft,
  findEmptyPropertyKey,
  buildUploadTasks,
  buildCreateObjectInput,
  buildUpdateObjectBody,
} from '@/lib/entity'
import { refuseLongDescription } from './refuse-long-description'
import { refuseLongName } from './refuse-long-name'
import { useLoadedForm } from './use-loaded-form'
import { usePickedFiles } from './use-picked-files'

const EMPTY_DRAFT: EntityDraft = {
  name: '',
  description: null,
  address: null,
  parentIds: [],
  properties: [],
}

export interface UseEntityFormOptions {
  /** When the entity was read, so a read that brings the same data still counts as one. */
  readAt?: number
  /** Parents to preset on a create draft (e.g. the "add child" flow). */
  defaultParentIds?: string[]
  /**
   * A locally-stored draft being resumed. Only meaningful when creating. The `id` is carried so the
   * reload effect can tell one draft from another — without it, resuming a second draft while the
   * sheet stays mounted would keep showing the first.
   */
  resumeDraft?: { id: string; draft: EntityDraft } | null
  /** Called after a successful create/update (or a no-op save) with the entity id. */
  /**
   * `addedParents` is empty on create and on any save that did not link a new parent. It exists
   * because `/objects` lists ROOTS: gaining a parent removes the object from the list the user is
   * looking at, and this is the only moment anything can say where it went.
   */
  onSaved?: (id: string, addedParents: string[]) => void
  /**
   * Called when the node says an earlier save with this form's key may already have gone through.
   * Keeps the user's work safe before they reload; returns whether that worked.
   */
  onKeyReused?: () => boolean
}

/**
 * The one form behind the EntitySheet. Loads an entity into an editable draft (or opens empty for
 * create) and, on submit, diffs it into a single write body. An unchanged edit is a no-op (empty
 * PATCH) — no network call. Shared by objects now; processes/templates reuse the same builders.
 *
 * File uploads attach AFTER the entity write: io2p requires an upload to target an existing entity, so
 * once the object is committed we resolve each pending pick's target and `files.upload(blob, target)`.
 * References author inline in the body. A failed upload does NOT roll back the (already-saved) entity —
 * it toasts; the file simply isn't attached (visible on the next reload as absent).
 *
 * A failed ENTITY WRITE is different: nothing was committed, so the draft is left untouched and dirty
 * for the user to retry or copy out of. The two failures are caught separately on purpose — sharing one
 * handler would skip the post-save reset after a mere upload failure and pretend the save didn't happen.
 */
export function useEntityForm(
  latest?: ObjectDTO | null,
  options: UseEntityFormOptions = {}
) {
  const { readAt, defaultParentIds, resumeDraft, onSaved, onKeyReused } =
    options
  const t = useTranslations()
  const client = useIomClient()
  const queryClient = useQueryClient()
  const pickedFiles = usePickedFiles()

  // A resumed draft already carries its own parents, so `defaultParentIds` must not overwrite them.
  const blankOrResumed = (): EntityDraft =>
    resumeDraft?.draft ?? { ...EMPTY_DRAFT, parentIds: defaultParentIds ?? [] }

  const {
    form,
    loaded: entity,
    page,
    hasNewerVersion,
    markSaved,
  } = useLoadedForm({
    latest: latest ?? null,
    readAt,
    toDraft: (from) => (from ? dtoToDraft(from) : blankOrResumed()),
    blankKey: resumeDraft?.id,
  })

  const { useCreate, useUpdate } = useObjects()
  const createMutation = useCreate()
  // One key per opened create form, sent on every Save until one succeeds: a Save pressed again
  // after a timeout must replay the first write, not make a second object. It exists from the
  // first render, so a double click sends the same key twice.
  const [createKey, setCreateKey] = useState(() => crypto.randomUUID())
  const updateMutation = useUpdate()
  const [isWriting, setIsWriting] = useState(false)

  const submit = form.handleSubmit(async (draft) => {
    let committed: ObjectDTO
    let wrote = !entity

    /**
     * Repeated here even though the input carries the same rule: Name lives on the Details tab, and
     * Radix unmounts an inactive tab, taking the field's registered rule with it. Saving from any
     * other tab therefore sent the empty name and read the node's 400 back as "failed to save".
     */
    if (!draft.name.trim()) {
      form.setError(
        'name',
        { type: 'required', message: 'objects.saveError.nameRequired' },
        { shouldFocus: true }
      )
      toast.error(t('objects.saveError.nameRequired'))
      return
    }

    if (refuseLongName(form, draft, !entity, t)) return
    if (refuseLongDescription(form, draft, !entity, t)) return

    // A property with content but no key is dropped by the builders, so saving would silently lose
    // the user's work. Refuse rather than pretend.
    const nameless = findEmptyPropertyKey(draft)
    if (nameless >= 0) {
      form.setError(`properties.${nameless}.key`, {
        type: 'required',
        message: 'objects.saveError.propertyKeyRequired',
      })
      toast.error(t('objects.saveError.propertyKeyRequired'))
      return
    }

    setIsWriting(true)
    try {
      if (entity) {
        const body = buildUpdateObjectBody(entity, draft)
        if (Object.keys(body).length > 0) {
          await updateMutation.mutateAsync({
            id: entity.id,
            body,
            options: { ifMatch: entity.currentVersion },
          })
          wrote = true
        }
        // Uploads need the committed tree (new value/property ids) to resolve their targets.
        committed = pickedFiles.hasUnsent(draft)
          ? await client.objects.get(entity.id)
          : entity
      } else {
        const res = await createMutation.mutateAsync({
          body: buildCreateObjectInput(draft),
          options: { idempotent: createKey },
        })
        setCreateKey(crypto.randomUUID())
        committed = res as unknown as ObjectDTO
      }
    } catch (err) {
      // The write failed, so nothing was committed. Keep the draft exactly as the user left it:
      // no reset, and no onSaved (which would close a create sheet). Returning (not rethrowing) is
      // what stops RHF re-throwing into an unhandled rejection.
      logger.error('Entity save failed', {
        entityId: entity?.id,
        status: iomStatus(err),
        err: err,
      })
      // The draft stays on its own version; Cancel then brings in the one read here.
      if (entity && isWriteConflict(err)) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.objects.detail(entity.id),
        })
      }
      if (isIdempotencyKeyReused(err)) {
        const key = onKeyReused?.()
          ? 'objects.saveError.mayHaveSavedDraftKept'
          : 'objects.saveError.mayHaveSaved'
        // Stays until closed: it asks the user to act, and a toast that fades is easy to miss.
        toast.error(t(key), { duration: Infinity, closeButton: true })
        form.setError('root.save', { type: 'server', message: t(key) })
        return
      }
      const message = entity ? editErrorMessage(err) : saveErrorMessage(err)
      toast.error(t(message.key, message.values))
      form.setError('root.save', {
        type: 'server',
        message: t(message.key, message.values),
      })
      return
    } finally {
      setIsWriting(false)
    }

    const knownParents = new Set((entity?.parents ?? []).map((p) => p.id))
    const addedParents = entity
      ? draft.parentIds.filter((id) => !knownParents.has(id))
      : []

    // Enqueued, NOT awaited: bytes can take minutes and the user shouldn't be held in a modal for
    // them. Save means "the object is stored"; the files follow, visible in the upload center, and
    // each one refetches the entity as it lands. That does mean Save can succeed while an upload
    // later fails — which is why the queue surfaces per-file status and retry rather than a toast
    // that vanishes.
    const uploads = pickedFiles.send(buildUploadTasks(committed, draft))
    markSaved(draft, { sent: wrote || uploads })
    onSaved?.(committed.id, addedParents)
  })

  return {
    form,
    /** The entity the form was loaded from: draw this one, not the newest answer. */
    loaded: entity,
    page,
    // While a save runs, the newer version is the one it just made.
    hasNewerVersion: hasNewerVersion && !isWriting,
    submit,
    isEditing: !!entity,
    // RHF holds this true for the WHOLE async handler, so it covers the post-save upload phase too —
    // the mutation flags alone go false while bytes are still going up.
    isSubmitting: form.formState.isSubmitting,
    /** The request is out: unlike `isSubmitting`, false while the form refuses its own fields. */
    isWriting,
    reset: () => form.reset(),
  }
}
