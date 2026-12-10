'use client'

import type { ReactNode } from 'react'
import type { EntityColumnDef } from '@/components/entity-list'
import type { ProcessListItem } from 'io2p-client'
import { ArrowRight, Pencil, RotateCcw, Share2, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui'
import { useAuth } from '@/contexts'
import {
  EntityActionsCell,
  type EntityRowAction,
  OwnerCell,
  type Permission,
  actionsColumn,
  canDelete,
  canEdit,
  canViewGrants,
  permissionWhenKnown,
  idColumn,
  nameColumn,
  selectColumn,
  textColumn,
  timestampColumn,
} from '@/components/entity-list'

export interface ProcessColumnActions {
  onViewDetails: (process: ProcessListItem) => void
  onEdit: (process: ProcessListItem) => void
  onShare: (process: ProcessListItem) => void
  onDelete: (process: ProcessListItem) => void
  onRestore: (process: ProcessListItem) => void
}

interface BuildProcessColumnsOptions {
  t: (key: string) => string
  actions: ProcessColumnActions
  /** Resolves each row's permission when the node sent none — an author owns what they created. */
  currentUserId?: string
}

export function buildProcessColumns({
  t,
  actions,
  currentUserId,
}: BuildProcessColumnsOptions): EntityColumnDef<ProcessListItem>[] {
  return [
    selectColumn<ProcessListItem>(),
    nameColumn<ProcessListItem>((p) => p.name, {
      header: t('objects.fields.name'),
      sortable: true,
      getDeleted: (p) => p.deleted,
      deletedLabel: t('objects.deletedBadge'),
    }),
    // The in→out shape is what distinguishes one process from another at a glance, and it is the
    // only thing the list can show about flows without fetching each aggregate.
    textColumn<ProcessListItem>(
      'flows',
      t('processes.fields.flows'),
      (p): ReactNode => (
        <span className="flex items-center gap-1.5 text-sm">
          <Badge variant="secondary" className="h-5 px-1.5">
            {p.inputs?.length ?? 0}
          </Badge>
          <ArrowRight className="h-3 w-3 text-muted-foreground" />
          <Badge variant="secondary" className="h-5 px-1.5">
            {p.outputs?.length ?? 0}
          </Badge>
        </span>
      )
    ),
    idColumn<ProcessListItem>((p) => p.id, t('objects.fields.uuid')),
    textColumn<ProcessListItem>(
      'createdBy',
      t('common.owner'),
      (p): ReactNode => (
        <OwnerCell ownerUserId={p.createdBy} ownerName={p.createdByName} />
      )
    ),
    timestampColumn<ProcessListItem>(
      'createdAt',
      t('objects.fields.created'),
      (p) => p.createdAt,
      { sortable: true }
    ),
    actionsColumn<ProcessListItem>(
      (p): ReactNode => (
        <ProcessActionsCell
          process={p}
          t={t}
          actions={actions}
          currentUserId={currentUserId}
        />
      ),
      t('common.actions')
    ),
  ]
}

// A component rather than an inline cell, so it can read auth — `buildProcessColumns` runs inside
// a `useMemo`, where a hook would be a violation.
function ProcessActionsCell({
  process,
  t,
  actions,
  currentUserId,
}: {
  process: ProcessListItem
  t: (key: string) => string
  actions: ProcessColumnActions
  currentUserId?: string
}) {
  const { authLoading } = useAuth()
  const permission = permissionWhenKnown(process, currentUserId, authLoading)

  return (
    <EntityActionsCell
      testIdPrefix="process"
      onViewDetails={() => actions.onViewDetails(process)}
      actions={rowActions(process, t, actions, permission)}
    />
  )
}

// A deleted process can only be restored — editing or re-deleting it would be rejected anyway.
function rowActions(
  process: ProcessListItem,
  t: (key: string) => string,
  actions: ProcessColumnActions,
  permission: Permission | undefined
): EntityRowAction[] {
  if (process.deleted) {
    return canDelete(permission)
      ? [
          {
            key: 'restore',
            label: t('common.restore'),
            icon: RotateCcw,
            onSelect: () => actions.onRestore(process),
          },
        ]
      : []
  }
  return [
    ...(canEdit(permission)
      ? [
          {
            key: 'edit',
            label: t('common.edit'),
            icon: Pencil,
            onSelect: () => actions.onEdit(process),
          },
        ]
      : []),
    // Offered where the sheet can do something: it works from the grant list, which the node serves
    // at `admin` only (an admin grantee included — `createdBy` would deny them).
    ...(canViewGrants(permission)
      ? [
          {
            key: 'share',
            label: t('access.share'),
            icon: Share2,
            onSelect: () => actions.onShare(process),
          },
        ]
      : []),
    // Its own rung: the node guards soft-delete at `admin`, not `write`.
    ...(canDelete(permission)
      ? [
          {
            key: 'delete',
            label: t('common.delete'),
            icon: Trash2,
            destructive: true,
            separated: true,
            onSelect: () => actions.onDelete(process),
          },
        ]
      : []),
  ]
}
