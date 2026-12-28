'use client'

import { useRef } from 'react'

import { useOptionalUploadEnqueue } from '@/contexts/upload-queue-context'
import {
  hasPendingUploads,
  type EntityDraft,
  type PendingUploadTask,
} from '@/lib/entity'

/**
 * Hands each picked file to the upload queue once. The pick stays in the form as a pending file
 * until the entity is read again, which can be minutes later, and every save in between sees it.
 */
export function usePickedFiles() {
  // Optional so the form hooks still render outside the provider (tests, isolated usage).
  const enqueue = useOptionalUploadEnqueue()
  const sent = useRef(new Set<string>())

  return {
    hasUnsent: (draft: EntityDraft) => hasPendingUploads(draft, sent.current),
    /** Returns whether there was anything to send. */
    send: (tasks: PendingUploadTask[]): boolean => {
      const unsent = tasks.filter((task) => !sent.current.has(task.id))
      if (!enqueue || unsent.length === 0) return false
      enqueue(unsent)
      unsent.forEach((task) => sent.current.add(task.id))
      return true
    },
  }
}
