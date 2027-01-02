'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { ProcessDTO } from 'io2p-client'

import { useProcesses } from '@/hooks/api/entities'
import { useIomClient } from '@/lib/io2p'
import {
  editErrorMessage,
  iomStatus,
  isWriteConflict,
  saveErrorMessage,
} from '@/lib/io2p-errors'
import { logger } from '@/lib/observability/logger'
import { queryKeys } from '@/lib/query-keys'
import {
  findEmptyPropertyKey,
  findEmptyFlowPropertyKey,
  uploadTasksFrom,
  EMPTY_PROCESS_DRAFT,
  processToDraft,
  buildCreateProcessInput,
  buildUpdateProcessBody,
  findEmptiedDirection,
  findFlowWithoutRef,
  resolveProcessUploadTargets,
} from '@/lib/entity'
import { refuseLongDescription } from './refuse-long-description'
import { refuseLongName } from './refuse-long-name'
import { useLoadedForm } from './use-loaded-form'
import { usePickedFiles } from './use-picked-files'

export interface UseProcessFormOptions {
  /** When the process was read, so a read that brings the same data still counts as one. */
  readAt?: number
  onSaved?: (id: string) => void
}

/**
 * The process counterpart of `useEntityForm`. Processes diff exactly like objects, so this is the
 * same contract — load into a draft, build one write body, no-op when nothing changed — over the
 * process resource and its two extra flow bags.
 *
 * Two validations run before the write, both because the node would otherwise reject the whole save
 * with an error the user cannot map back to a row: a flow with no target, and the node's rule that a
 * process needs at least one input AND one output.
 */
export function useProcessForm(
  latest?: ProcessDTO | null,
  options: UseProcessFormOptions = {}
) {
  const { readAt, onSaved } = options
  const t = useTranslations()
  const client = useIomClient()
  const queryClient = useQueryClient()
  const pickedFiles = usePickedFiles()

  const {
    form,
    loaded: process,
    page,
    hasNewerVersion,
    markSaved,
  } = useLoadedForm({
    latest: latest ?? null,
    readAt,
    toDraft: (from) => (from ? processToDraft(from) : EMPTY_PROCESS_DRAFT),
  })

  const { useCreate, useUpdate } = useProcesses()
  const createMutation = useCreate()
  const updateMutation = useUpdate()
  const [isWriting, setIsWriting] = useState(false)

  const submit = form.handleSubmit(async (draft) => {
    // Name lives on the Details tab, and Radix unmounts an inactive tab along with the field's
    // registered rule — saving from any other tab reached the node and came back a 400.
    if (!draft.name.trim()) {
      form.setError(
        'name',
        { type: 'required', message: 'processes.saveError.nameRequired' },
        { shouldFocus: true }
      )
      toast.error(t('processes.saveError.nameRequired'))
      return
    }

    if (refuseLongName(form, draft, !process, t)) return
    if (refuseLongDescription(form, draft, !process, t)) return

    const nameless = findEmptyPropertyKey(draft)
    if (nameless >= 0) {
      form.setError(`properties.${nameless}.key`, {
        type: 'required',
        message: 'objects.saveError.propertyKeyRequired',
      })
      toast.error(t('objects.saveError.propertyKeyRequired'))
      return
    }

    // Flow properties are a second mount of the same fields and the builder drops a
    // blank-key one just the same — without this the value vanishes under a success toast.
    const namelessFlow = findEmptyFlowPropertyKey(draft)
    if (namelessFlow) {
      form.setError(namelessFlow, {
        type: 'required',
        message: 'objects.saveError.propertyKeyRequired',
      })
      toast.error(t('objects.saveError.propertyKeyRequired'))
      return
    }

    const flowWithoutRef = findFlowWithoutRef(draft)
    if (flowWithoutRef) {
      form.setError(`${flowWithoutRef.bag}.${flowWithoutRef.index}.ref`, {
        type: 'required',
      })
      toast.error(t('processes.saveError.flowNeedsObject'))
      return
    }

    // Counts LIVE flows, not entries: a bag whose rows are all soft-deleted still has length, and
    // the node 422s on emptying a direction. Naming the side beats making the user guess which.
    const emptied = findEmptiedDirection(draft)
    if (emptied) {
      toast.error(
        t(
          emptied === 'inputs'
            ? 'processes.saveError.needsInput'
            : 'processes.saveError.needsOutput'
        )
      )
      return
    }

    let committed: ProcessDTO
    let wrote = !process
    setIsWriting(true)
    try {
      if (process) {
        const body = buildUpdateProcessBody(process, draft)
        if (Object.keys(body).length > 0) {
          await updateMutation.mutateAsync({
            id: process.id,
            body,
            options: { ifMatch: process.currentVersion },
          })
          wrote = true
        }
        committed = pickedFiles.hasUnsent(draft)
          ? await client.processes.get(process.id)
          : process
      } else {
        const res = await createMutation.mutateAsync({
          body: buildCreateProcessInput(draft),
        })
        committed = res as unknown as ProcessDTO
      }
    } catch (err) {
      // Nothing was committed, so the draft is left exactly as the user had it: no reset, no
      // onSaved.
      logger.error('Process save failed', {
        processId: process?.id,
        status: iomStatus(err),
        err: err,
      })
      // The draft stays on its own version; Cancel then brings in the one read here.
      if (process && isWriteConflict(err)) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.processes.detail(process.id),
        })
      }
      const message = process ? editErrorMessage(err) : saveErrorMessage(err)
      toast.error(t(message.key, message.values))
      form.setError('root.save', {
        type: 'server',
        message: t(message.key, message.values),
      })
      return
    } finally {
      setIsWriting(false)
    }

    // Flow-scoped, so a file picked inside an input attaches to THAT flow rather than to the
    // process — io2p narrows the target with `flow: {direction, flowId}`.
    const uploads = pickedFiles.send(
      uploadTasksFrom(resolveProcessUploadTargets(committed, draft))
    )

    markSaved(draft, { sent: wrote || uploads })
    onSaved?.(committed.id)
  })

  return {
    form,
    /** The process the form was loaded from: draw this one, not the newest answer. */
    loaded: process,
    page,
    // While a save runs, the newer version is the one it just made.
    hasNewerVersion: hasNewerVersion && !isWriting,
    submit,
    isEditing: !!process,
    isSubmitting: form.formState.isSubmitting,
    /** The request is out: unlike `isSubmitting`, false while the form refuses its own fields. */
    isWriting,
  }
}
