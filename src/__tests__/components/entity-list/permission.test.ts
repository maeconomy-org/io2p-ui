import { describe, it, expect } from 'vitest'

import {
  canDelete,
  canEdit,
  canLinkUnder,
  canMove,
  canReshare,
  canViewGrants,
  canRestore,
  accessUnknown,
  sheetPermission,
  linkRefusalNotes,
  linkUnderRefusal,
  permissionOf,
  permissionWhenKnown,
} from '@/components/entity-list/permission'

describe('the permission ladder', () => {
  it('lets a read-only viewer do nothing but look', () => {
    expect(canEdit('read')).toBe(false)
    expect(canReshare('read')).toBe(false)
    expect(canDelete('read')).toBe(false)
    expect(canRestore('read')).toBe(false)
  })

  it('lets a write grantee edit, but not share or delete', () => {
    expect(canEdit('write')).toBe(true)
    expect(canReshare('write')).toBe(false)
    expect(canDelete('write')).toBe(false)
  })

  it('lets a share grantee edit and reshare, but not delete', () => {
    expect(canEdit('share')).toBe(true)
    expect(canReshare('share')).toBe(true)
    expect(canDelete('share')).toBe(false)
  })

  it('reserves delete and restore for admin, which is not implied by write', () => {
    expect(canDelete('admin')).toBe(true)
    expect(canRestore('admin')).toBe(true)
    // The route guard on DELETE is `admin`; treating it as a write would offer the control to
    // every write grantee and 403 each one.
    expect(canDelete('write')).toBe(false)
    expect(canRestore('write')).toBe(false)
  })

  it('offers everything when the node sent no verdict', () => {
    // A node predating the field omits it. Hiding the controls then would read as a total
    // regression on the viewer's OWN rows; the node still refuses anything they may not do.
    expect(canEdit(undefined)).toBe(true)
    expect(canDelete(undefined)).toBe(true)
  })
})

describe('permissionOf', () => {
  it('prefers the verdict from the node over any local guess', () => {
    expect(permissionOf({ permission: 'read', createdBy: 'me' }, 'me')).toBe(
      'read'
    )
  })

  it('treats the author as admin, since author is owner here', () => {
    expect(permissionOf({ createdBy: 'me' }, 'me')).toBe('admin')
  })

  it('says nothing about a row it cannot place', () => {
    expect(permissionOf({ createdBy: 'them' }, 'me')).toBeUndefined()
    expect(permissionOf({ createdBy: 'me' }, undefined)).toBeUndefined()
  })

  it('composes with the ladder so an owner keeps every control', () => {
    const mine = permissionOf({ createdBy: 'me' }, 'me')
    expect(canDelete(mine)).toBe(true)
    expect(canReshare(mine)).toBe(true)
  })
})

/**
 * Reading WHO ELSE can reach a resource is the strictest of the node's three sharing bars:
 * granting needs `share`, reading the grant list needs `admin`, revoking needs `admin` or having
 * granted it yourself. The sheet used to gate the list on `createdBy === userId`, which refused an
 * `admin` grantee something the node would have answered, and promised a `share` grantee a list
 * they could never get.
 */
describe('canViewGrants', () => {
  it('answers only at admin', () => {
    expect(canViewGrants('admin')).toBe(true)
    expect(canViewGrants('share')).toBe(false)
    expect(canViewGrants('write')).toBe(false)
    expect(canViewGrants('read')).toBe(false)
  })

  // One rung above `canReshare`, on purpose: granting adds your own access, reading the list
  // exposes everyone else's. A `share` grantee may do the first and not the second.
  it('is stricter than resharing', () => {
    expect(canReshare('share')).toBe(true)
    expect(canViewGrants('share')).toBe(false)
  })

  // Absent means the node does not send the field — an older deployment, not a denial. Losing
  // every control on a version skew is the worse failure, and the node still enforces.
  it('treats an absent permission as unrestricted, like every other rung', () => {
    expect(canViewGrants(undefined)).toBe(true)
    expect(canDelete(undefined)).toBe(true)
  })
})

describe('moving an object and linking under one', () => {
  it('lets only admin move an object', () => {
    expect(canMove('admin')).toBe(true)
    expect(canMove('share')).toBe(false)
    expect(canMove('write')).toBe(false)
    expect(canMove('read')).toBe(false)
  })

  it('lets write and above link under an object', () => {
    expect(canLinkUnder('admin')).toBe(true)
    expect(canLinkUnder('share')).toBe(true)
    expect(canLinkUnder('write')).toBe(true)
    expect(canLinkUnder('read')).toBe(false)
  })

  it('lets a share grantee link under an object but not move it', () => {
    expect(canLinkUnder('share')).toBe(true)
    expect(canMove('share')).toBe(false)
  })

  it('treats an absent permission as unrestricted, like every other rung', () => {
    expect(canMove(undefined)).toBe(true)
    expect(canLinkUnder(undefined)).toBe(true)
  })
})

describe('linkUnderRefusal', () => {
  it('names the missing access for a read-only row', () => {
    expect(linkUnderRefusal({ permission: 'read' }, 'me')).toBe(
      'objects.needsWriteAccess'
    )
  })

  it('refuses nothing at write or above', () => {
    expect(linkUnderRefusal({ permission: 'write' }, 'me')).toBeNull()
    expect(linkUnderRefusal({ permission: 'admin' }, 'me')).toBeNull()
  })

  it('keeps rows the viewer owns choosable before the node sends a verdict', () => {
    expect(linkUnderRefusal({ createdBy: 'me' }, 'me')).toBeNull()
  })

  it('says the level is unknown, not read-only, for a foreign row without a verdict', () => {
    expect(linkUnderRefusal({ createdBy: 'them' }, 'me')).toBe(
      'objects.accessUnknown'
    )
    expect(linkUnderRefusal({}, 'me')).toBe('objects.accessUnknown')
  })

  it('says unknown for an owned row while the viewer is still loading', () => {
    expect(linkUnderRefusal({ createdBy: 'me' }, undefined)).toBe(
      'objects.accessUnknown'
    )
  })

  it('prefers the node verdict over the owner fallback', () => {
    expect(
      linkUnderRefusal({ permission: 'read', createdBy: 'me' }, 'me')
    ).toBe('objects.needsWriteAccess')
  })
})

describe('linkRefusalNotes', () => {
  it('gives no note when nothing is refused', () => {
    expect(linkRefusalNotes([null, null])).toEqual([])
  })

  it('names view-only rows and unknown rows apart', () => {
    expect(linkRefusalNotes(['objects.needsWriteAccess'])).toEqual([
      'objects.viewOnlyNotChoosable',
    ])
    expect(linkRefusalNotes(['objects.accessUnknown'])).toEqual([
      'objects.accessUnknownNotChoosable',
    ])
    expect(
      linkRefusalNotes([
        'objects.accessUnknown',
        null,
        'objects.needsWriteAccess',
      ])
    ).toEqual([
      'objects.viewOnlyNotChoosable',
      'objects.accessUnknownNotChoosable',
    ])
  })
})

describe('accessUnknown', () => {
  it('is true for a foreign row with no level, and for any row while the viewer loads', () => {
    expect(accessUnknown({ createdBy: 'them' }, 'me')).toBe(true)
    expect(accessUnknown({ createdBy: 'me' }, undefined)).toBe(true)
  })

  it('is false when the node or ownership answers', () => {
    expect(accessUnknown({ permission: 'read' }, 'me')).toBe(false)
    expect(accessUnknown({ createdBy: 'me' }, 'me')).toBe(false)
  })
})

describe('sheetPermission', () => {
  it('is the node verdict, or the owner fallback', () => {
    expect(sheetPermission({ permission: 'write' }, 'me')).toBe('write')
    expect(sheetPermission({ createdBy: 'me' }, 'me')).toBe('admin')
  })

  it('reads an unknown level as read-only once the viewer is known', () => {
    expect(sheetPermission({ createdBy: 'them' }, 'me')).toBe('read')
  })

  it('stays open while there is no entity yet or no viewer yet', () => {
    expect(sheetPermission(undefined, 'me')).toBeUndefined()
    expect(sheetPermission({ createdBy: 'them' }, undefined)).toBeUndefined()
  })
})

describe('permissionWhenKnown (object and process list rows)', () => {
  const me = 'user-me'

  it('keeps the level the node sent', () => {
    expect(
      permissionWhenKnown(
        { permission: 'write', createdBy: 'other' },
        me,
        false
      )
    ).toBe('write')
  })

  it('reads an owned row with no level as admin', () => {
    expect(permissionWhenKnown({ createdBy: me }, me, false)).toBe('admin')
  })

  it('reads a foreign row with no level as read: no write action', () => {
    const level = permissionWhenKnown({ createdBy: 'other' }, me, false)
    expect(level).toBe('read')
    expect(canEdit(level)).toBe(false)
    expect(canDelete(level)).toBe(false)
  })

  it('reads every row without a level as read while the viewer loads', () => {
    expect(permissionWhenKnown({ createdBy: me }, undefined, true)).toBe('read')
  })
})
