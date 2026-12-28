'use client'

import { useCallback, useMemo, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { RowSelectionState } from '@tanstack/react-table'
import type { ObjectListItem, Page } from 'io2p-client'

import {
  accessUnknown,
  canDelete,
  canMove,
  canReshare,
  permissionWhenKnown,
} from '@/components/entity-list'
import { useAuth } from '@/contexts'
import { useObjects } from '@/hooks/api/entities'
import type { BulkOutcome } from '@/hooks/api/create-entity-hooks'
import { logger } from '@/lib/observability/logger'

import { buildObjectColumns } from './object-columns'
import { useCreateTemplateFromObject } from './use-create-template-from-object'

/** A toast can name a few objects; past that, it counts them. */
const NAMED_FAILURES = 3

interface UseObjectListPageOptions {
  /** The page on screen. Selection resolves row ids against it, so it must be the rendered one. */
  page?: Page<ObjectListItem>
  /** Offered as a row action only where single-object sharing exists (the root list). */
  onShare?: (object: ObjectListItem) => void
}

/**
 * Everything `/objects` and `/objects/[uuid]` do identically: page size, the deleted filter, row
 * selection, the six row-action targets, the delete/restore mutations and their bulk forms.
 *
 * The two pages had all of this twice, verbatim, and it had already drifted — the root list's
 * Duplicate action was gated behind a second boolean nothing ever set, so it silently did nothing
 * while the children page's worked. One copy is the fix and the guard against the next one.
 *
 * What is NOT here is what genuinely differs: the root list's scope filter, view toggle and drafts;
 * the children page's parent header and breadcrumb; and both double-click handlers, which navigate
 * differently on purpose.
 */
export function useObjectListPage({ page, onShare }: UseObjectListPageOptions) {
  const t = useTranslations()
  const format = useFormatter()
  const { userId } = useAuth()

  // Row-action targets. Each is its own state rather than one tagged union because they are
  // independent — a QR modal and a delete confirm can be open over the same row without conflict.
  const [selectedObject, setSelectedObject] = useState<ObjectListItem | null>(
    null
  )
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [qrTarget, setQrTarget] = useState<ObjectListItem | null>(null)
  const [duplicateTarget, setDuplicateTarget] = useState<ObjectListItem | null>(
    null
  )
  const [objectToDelete, setObjectToDelete] = useState<ObjectListItem | null>(
    null
  )

  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [bulkParentOpen, setBulkParentOpen] = useState(false)
  const [shareBundleOpen, setShareBundleOpen] = useState(false)

  const { useRemove, useRestore, useBulkRemove, useBulkRestore } = useObjects()
  const removeMutation = useRemove()
  const restoreMutation = useRestore()
  const bulkRemove = useBulkRemove()
  const bulkRestore = useBulkRestore()

  const templateFromObject = useCreateTemplateFromObject()
  const setTemplateSource = templateFromObject.setSource

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection]
  )
  const selectedObjects = useMemo(
    () => (page?.data ?? []).filter((o) => rowSelection[o.id]),
    [page, rowSelection]
  )
  // The rows a lifecycle verb may actually touch. Selection itself stays whole — the user picked
  // those rows — but sending the rest would only 403 each one.
  // A row with no level that the viewer does not own is UNKNOWN, not unrestricted: no action is
  // offered on it, and the bar says how many were left out.
  const levelOf = useCallback(
    (o: ObjectListItem) => permissionWhenKnown(o, userId, false),
    [userId]
  )
  const deletableObjects = useMemo(
    () => selectedObjects.filter((o) => canDelete(levelOf(o))),
    [selectedObjects, levelOf]
  )
  const unknownAccessCount = useMemo(
    () => selectedObjects.filter((o) => accessUnknown(o, userId)).length,
    [selectedObjects, userId]
  )
  // Its own rung, not `deletableObjects`: a bundle needs `share` on EVERY resource or the node
  // refuses the whole call, and `share` sits below `admin`.
  const shareableObjects = useMemo(
    () => selectedObjects.filter((o) => canReshare(levelOf(o))),
    [selectedObjects, levelOf]
  )
  // Moving needs `admin` on each object (D135), and a deleted object is refused before that (409:
  // restore it first). Set parent PATCHes them one by one and stops at the first refusal, so an
  // unmovable row in the list would leave the rest half-moved.
  const movableObjects = useMemo(
    () => selectedObjects.filter((o) => !o.deleted && canMove(levelOf(o))),
    [selectedObjects, levelOf]
  )
  const clearSelection = useCallback(() => setRowSelection({}), [])

  const openDetails = useCallback((object: ObjectListItem) => {
    setSelectedObject(object)
    setIsDetailsOpen(true)
  }, [])

  const handleRestore = useCallback(
    async (object: ObjectListItem) => {
      try {
        await restoreMutation.mutateAsync({ id: object.id })
      } catch (error) {
        logger.error('Restore object error:', { err: error })
      }
    },
    [restoreMutation]
  )

  const confirmDelete = useCallback(async () => {
    if (!objectToDelete) return
    try {
      await removeMutation.mutateAsync({ id: objectToDelete.id })
    } catch (error) {
      logger.error('Delete object error:', { err: error })
    } finally {
      setObjectToDelete(null)
    }
  }, [objectToDelete, removeMutation])

  // A failure stops nothing: the rest still go, and the toast names what did not, so the user
  // knows which rows to look at instead of retrying the whole batch.
  const reportFailures = useCallback(
    (
      failures: BulkOutcome['failures'],
      rows: ObjectListItem[],
      key: 'deleteFailed' | 'restoreFailed'
    ) => {
      if (failures.length === 0) return
      logger.error('Bulk write error:', {
        err: failures[0].error,
        failed: failures.length,
      })
      const nameOf = new Map(rows.map((o) => [o.id, o.name]))
      const shown = failures
        .slice(0, NAMED_FAILURES)
        .map(({ id }) => nameOf.get(id) || id)
      const rest = failures.length - shown.length
      toast.error(
        t(`objects.bulk.${key}`, {
          count: failures.length,
          names: format.list(
            rest > 0
              ? [...shown, t('objects.bulk.andMore', { count: rest })]
              : shown,
            { type: 'unit' }
          ),
        })
      )
    },
    [t, format]
  )

  const runBulkDelete = useCallback(async () => {
    const rows = deletableObjects.filter((o) => !o.deleted)
    try {
      reportFailures(
        (await bulkRemove.mutateAsync(rows.map((o) => o.id))).failures,
        rows,
        'deleteFailed'
      )
    } catch (error) {
      logger.error('Bulk delete error:', { err: error })
    } finally {
      setConfirmBulkDelete(false)
      clearSelection()
    }
  }, [deletableObjects, bulkRemove, reportFailures, clearSelection])

  const runBulkRestore = useCallback(async () => {
    const rows = deletableObjects.filter((o) => o.deleted)
    try {
      reportFailures(
        (await bulkRestore.mutateAsync(rows.map((o) => o.id))).failures,
        rows,
        'restoreFailed'
      )
    } catch (error) {
      logger.error('Bulk restore error:', { err: error })
    } finally {
      clearSelection()
    }
  }, [deletableObjects, bulkRestore, reportFailures, clearSelection])

  const columns = useMemo(
    () =>
      buildObjectColumns({
        t,
        enableSelection: true,
        isDeleting: removeMutation.isPending,
        isRestoring: restoreMutation.isPending,
        actions: {
          onViewDetails: openDetails,
          onShowQRCode: setQrTarget,
          onDuplicate: setDuplicateTarget,
          onCreateTemplate: setTemplateSource,
          onShare,
          onDelete: setObjectToDelete,
          onRestore: handleRestore,
        },
      }),
    [
      t,
      removeMutation.isPending,
      restoreMutation.isPending,
      openDetails,
      handleRestore,
      setTemplateSource,
      onShare,
    ]
  )

  return {
    columns,
    rowSelection,
    setRowSelection,
    selectedIds,
    selectedObjects,
    // Both verbs are guarded at `admin`, so a selection is actionable only where the viewer holds
    // it — deleted-ness alone would offer the button and 403 on the rows it cannot touch.
    anySelectedDeleted: deletableObjects.some((o) => o.deleted),
    canDeleteSelection: deletableObjects.some((o) => !o.deleted),
    unknownAccessCount,
    deletableObjects,
    shareableObjects,
    movableObjects,
    clearSelection,

    isDeleting: removeMutation.isPending || bulkRemove.isPending,
    isRestoring: restoreMutation.isPending || bulkRestore.isPending,
    isBusy:
      removeMutation.isPending ||
      restoreMutation.isPending ||
      bulkRemove.isPending ||
      bulkRestore.isPending,

    openDetails,
    handleRestore,
    confirmDelete,
    runBulkDelete,
    runBulkRestore,

    selectedObject,
    isDetailsOpen,
    setIsDetailsOpen,
    qrTarget,
    setQrTarget,
    duplicateTarget,
    setDuplicateTarget,
    objectToDelete,
    setObjectToDelete,
    confirmBulkDelete,
    setConfirmBulkDelete,
    bulkParentOpen,
    setBulkParentOpen,
    shareBundleOpen,
    setShareBundleOpen,

    templateFromObject,
  }
}

export type ObjectListPageState = ReturnType<typeof useObjectListPage>
