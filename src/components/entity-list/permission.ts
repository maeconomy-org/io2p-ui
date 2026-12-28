/**
 * What the signed-in user may do with an object or a process.
 *
 * The node returns its own verdict as `permission` on the entity — the union of every grant that
 * reaches the caller, most-permissive wins. This module is the one place that turns that string
 * into an answer, so the thresholds live here rather than at fifteen call sites.
 *
 * The rungs mirror io2p-core's route guards exactly (`objects/routes/crud.routes.ts`): GET needs
 * `read`, PATCH needs `write`, and soft-delete + restore need `admin` — delete is NOT a write.
 *
 * Objects and processes only. Formulas, constants and templates are shared read-only by
 * construction, so ownership answers the same question there — see `canWriteLibraryItem`.
 */

/** The node's permission ladder, weakest first. */
export type Permission = 'read' | 'write' | 'share' | 'admin'

const RANK: Record<Permission, number> = {
  read: 0,
  write: 1,
  share: 2,
  admin: 3,
}

/**
 * Absent means UNRESTRICTED, not restricted.
 *
 * A node that predates the field omits it, and a viewer looking at their own rows must not lose
 * every control because of a version skew — the same reasoning that makes an unresolved owner
 * writable in `canWriteLibraryItem`. The node is still the enforcer; this only decides what to
 * offer.
 */
function meets(
  permission: Permission | undefined,
  required: Permission
): boolean {
  if (!permission) return true
  return RANK[permission] >= RANK[required]
}

/** Where a level sits on the ladder, weakest first — for comparing two known levels. */
export function permissionRank(permission: Permission): number {
  return RANK[permission]
}

/** May the viewer change this entity? PATCH is guarded at `write`. */
export function canEdit(permission?: Permission): boolean {
  return meets(permission, 'write')
}

/** May the viewer share this entity onward? Granting is guarded at `share`. */
export function canReshare(permission?: Permission): boolean {
  return meets(permission, 'share')
}

/**
 * May the viewer read WHO ELSE can reach this entity? Guarded at `admin`.
 *
 * The node draws three lines across one sheet, and they are not the same line: granting needs
 * `share`, reading the grant list needs `admin`, revoking needs `admin` or having granted it
 * yourself. Reading the list is the strictest because it exposes other people's access, where
 * granting only adds your own.
 *
 * Objects and processes only. A formula, constant or template carries no `permission` at all, so
 * `meets` would read the absence as unrestricted and answer TRUE for a stranger — ownership is
 * the whole answer for those, and their pages compare the owner directly.
 */
export function canViewGrants(permission?: Permission): boolean {
  return meets(permission, 'admin')
}

/** May the viewer soft-delete this entity? Guarded at `admin`, not `write`. */
export function canDelete(permission?: Permission): boolean {
  return meets(permission, 'admin')
}

/** May the viewer restore it? The same rung as delete — both are lifecycle events. */
export function canRestore(permission?: Permission): boolean {
  return meets(permission, 'admin')
}

/**
 * May the viewer move this object — add or remove one of its parents? Guarded at `admin`.
 *
 * A parent passes its subtree grants down, so a writer who moved an object under a parent they
 * administer would gain admin on it (io2p-core D135). `share` is not enough either: a share holder
 * can only grant up to their own level. Objects only — processes have no parents.
 */
export function canMove(permission?: Permission): boolean {
  return meets(permission, 'admin')
}

/**
 * May the viewer put an object under this one? Guarded at `write` (D135): a child counts in its
 * parent's totals, so reading the parent is not enough.
 *
 * The same rung as `canEdit` today, named apart so that if the node ever moves one rule, only its
 * own call sites move.
 */
export function canLinkUnder(permission?: Permission): boolean {
  return meets(permission, 'write')
}

export type LinkRefusal = 'objects.needsWriteAccess' | 'objects.accessUnknown'

/**
 * Why a picker row cannot be chosen as a parent, as a message key — or null when it can.
 *
 * Every parent picker shows this one reason, so they read the same. A row with no level that the
 * viewer does not own is UNKNOWN (the node left `permission` off), not read-only: it is not offered
 * until the level is known.
 */
export function linkUnderRefusal(
  entity: { permission?: Permission; createdBy?: string },
  viewerId?: string
): LinkRefusal | null {
  const level = permissionOf(entity, viewerId)
  if (!level) return 'objects.accessUnknown'
  return canLinkUnder(level) ? null : 'objects.needsWriteAccess'
}

/** The note under a picker for the refusals in its rows: one line per kind of refusal. */
export function linkRefusalNotes(
  refusals: Array<LinkRefusal | null>
): Array<'objects.viewOnlyNotChoosable' | 'objects.accessUnknownNotChoosable'> {
  const notes: Array<
    'objects.viewOnlyNotChoosable' | 'objects.accessUnknownNotChoosable'
  > = []
  if (refusals.includes('objects.needsWriteAccess'))
    notes.push('objects.viewOnlyNotChoosable')
  if (refusals.includes('objects.accessUnknown'))
    notes.push('objects.accessUnknownNotChoosable')
  return notes
}

/**
 * The permission an entity's author holds on it.
 *
 * Objects and processes have no separate owner — their author IS their owner (io2p-core,
 * `shared/entity.user-names.ts`), so `createdBy` identifies the owner and an owner is `admin`.
 * Lets a caller answer for its own rows before the node's field is populated.
 */
export function permissionOf(
  entity: { permission?: Permission; createdBy?: string },
  viewerId?: string
): Permission | undefined {
  if (entity.permission) return entity.permission
  if (viewerId && entity.createdBy === viewerId) return 'admin'
  return undefined
}

/**
 * The level for a row of the object or process LIST, never "unrestricted". `useAuth().userId` stays
 * undefined until the session and core's `/me` resolve, and a foreign row without a level means
 * unknown (io2p-core `permissionWave`). Both give `read`: no write action on the row.
 */
export function permissionWhenKnown(
  entity: { permission?: Permission; createdBy?: string },
  viewerId: string | undefined,
  viewerLoading: boolean
): Permission {
  if (entity.permission) return entity.permission
  if (viewerLoading) return 'read'
  return permissionOf(entity, viewerId) ?? 'read'
}

/** True when nothing says what the viewer may do with the row: not the node, not ownership. */
export function accessUnknown(
  entity: { permission?: Permission; createdBy?: string },
  viewerId: string | undefined
): boolean {
  return permissionOf(entity, viewerId) === undefined
}

/**
 * The level an object or process SHEET decides its Edit and Delete on. Once there is an entity and
 * a viewer, an unknown level is `read`. Before either exists it stays undefined, which the ladder
 * reads as open: a create form has no entity, and a sheet opened straight into editing has none
 * yet.
 */
export function sheetPermission(
  entity: { permission?: Permission; createdBy?: string } | null | undefined,
  viewerId: string | undefined
): Permission | undefined {
  if (!entity) return undefined
  if (!viewerId) return entity.permission
  return permissionWhenKnown(entity, viewerId, false)
}
