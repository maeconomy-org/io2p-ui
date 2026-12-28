/** A form and the read that fills it, together: only the node is not real here. */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { PreconditionFailedError } from 'io2p-client'

const node = vi.hoisted(() => {
  const resource = () => ({ get: vi.fn(), update: vi.fn() })
  return { objects: resource(), processes: resource() }
})
const enqueue = vi.fn()

vi.mock('@/lib/io2p', () => ({ useIomClient: () => node }))
vi.mock('@/contexts/upload-queue-context', () => ({
  useOptionalUploadQueue: () => ({ enqueue }),
}))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { useEntityForm } from '@/components/entity-sheet/hooks/use-entity-form'
import { useProcessForm } from '@/components/entity-sheet/hooks/use-process-form'
import { useObjects, useProcesses } from '@/hooks/api/entities'

const flow = (id: string) => [{ id, ref: 'obj-1', properties: [] }]
const answer = (currentVersion: number, name: string) => ({
  id: 'id-1',
  name,
  currentVersion,
  properties: [],
  parents: [],
  inputs: flow('in-1'),
  outputs: flow('out-1'),
})

function useObjectSheet() {
  const { data, dataUpdatedAt } = useObjects().useGet('id-1')
  return useEntityForm(data, { readAt: dataUpdatedAt })
}
function useProcessSheet() {
  const { data, dataUpdatedAt } = useProcesses().useGet('id-1')
  return useProcessForm(data, { readAt: dataUpdatedAt })
}
type Sheet = { current: ReturnType<typeof useObjectSheet> }

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

const nameIn = (sheet: Sheet) => sheet.current.form.getValues('name')
const type = (sheet: Sheet, name: string) =>
  act(() => sheet.current.form.setValue('name', name, { shouldDirty: true }))
const save = (sheet: Sheet) =>
  act(async () => {
    await sheet.current.submit()
  })

describe.each([
  ['object', node.objects, useObjectSheet],
  [
    'process',
    node.processes,
    useProcessSheet as unknown as typeof useObjectSheet,
  ],
] as const)('a save of the %s form', (_kind, resource, useSheet) => {
  beforeEach(() => {
    vi.resetAllMocks()
    resource.get.mockResolvedValueOnce(answer(3, 'Wall'))
  })

  async function open(): Promise<Sheet> {
    const { result } = renderHook(useSheet, { wrapper })
    await waitFor(() => expect(nameIn(result)).toBe('Wall'))
    return result
  }

  it('says that it writes until the last answer, also for the read a new file needs', async () => {
    const answers: ((value: object) => void)[] = []
    const wait = () => new Promise((resolve) => answers.push(resolve))
    const sheet = await open()
    type(sheet, 'My edit')
    act(() =>
      sheet.current.form.setValue('files', [
        { _localId: 'l1', kind: 'upload', blob: new File(['x'], 'plan.pdf') },
      ])
    )
    resource.update.mockImplementation(wait)
    resource.get.mockImplementation(wait)
    expect(sheet.current.isWriting).toBe(false)
    let saving: Promise<void> | undefined
    act(() => {
      saving = sheet.current.submit()
    })
    await waitFor(() => expect(answers).toHaveLength(1))
    expect(sheet.current.isWriting).toBe(true)
    await act(async () => answers[0](answer(4, 'My edit')))
    await waitFor(() => expect(answers.length).toBeGreaterThan(1))
    expect(sheet.current.isWriting).toBe(true)
    // The version of this very save arrives here, before the save has ended.
    await act(async () => answers[1](answer(4, 'My edit')))
    await waitFor(() => expect(answers.length).toBeGreaterThan(2))
    expect(sheet.current.hasNewerVersion).toBe(false)
    resource.get.mockResolvedValue(answer(4, 'My edit'))
    await act(async () => {
      answers.forEach((give) => give(answer(4, 'My edit')))
      await saving
    })
    expect(sheet.current.isWriting).toBe(false)
  })

  it('stops writing when it fails', async () => {
    resource.update.mockRejectedValueOnce(new Error('down'))
    const sheet = await open()
    type(sheet, 'My edit')
    await save(sheet)
    expect(sheet.current.isWriting).toBe(false)
  })

  it('keeps what was typed while it ran as an unsaved change', async () => {
    const sheet = await open()
    type(sheet, 'My edit')
    resource.update.mockImplementation(async () => {
      sheet.current.form.setValue('description', 'Late', { shouldDirty: true })
      return answer(4, 'My edit')
    })
    resource.get.mockResolvedValue(answer(4, 'My edit'))
    await save(sheet)
    await waitFor(() => expect(resource.get).toHaveBeenCalledTimes(2))
    expect(sheet.current.form.getValues('description')).toBe('Late')
    expect(sheet.current.page).toBe('draft')
  })

  it('ends on the new version, so the next one is not in conflict with it', async () => {
    let give: (value: object) => void = () => {}
    resource.update.mockResolvedValue(answer(4, 'First'))
    const sheet = await open()
    resource.get.mockReturnValue(new Promise((resolve) => (give = resolve)))
    type(sheet, 'First')
    let saving: Promise<void> | undefined
    act(() => {
      saving = sheet.current.submit()
    })
    await waitFor(() => expect(resource.get).toHaveBeenCalledTimes(2))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(sheet.current.isWriting).toBe(true)
    await act(async () => {
      give(answer(4, 'First'))
      await saving
    })
    expect(sheet.current.isWriting).toBe(false)
    expect(sheet.current.page).toBe('loaded')

    type(sheet, 'Second')
    await save(sheet)
    expect(resource.update).toHaveBeenLastCalledWith(
      'id-1',
      { name: 'Second' },
      { ifMatch: 4 }
    )
  })

  it('with nothing to write leaves the page as it was loaded', async () => {
    const sheet = await open()
    act(() =>
      sheet.current.form.setValue('description', '', { shouldDirty: true })
    )
    expect(sheet.current.page).toBe('draft')
    await save(sheet)
    expect(resource.update).not.toHaveBeenCalled()
    expect(sheet.current.page).toBe('loaded')
    expect(sheet.current.form.getValues('description')).toBeNull()
  })

  it('with only a file still waits for the read that shows it', async () => {
    resource.get.mockResolvedValue(answer(3, 'Wall'))
    const sheet = await open()
    act(() =>
      sheet.current.form.setValue(
        'files',
        [{ _localId: 'l1', kind: 'upload', blob: new File(['x'], 'plan.pdf') }],
        { shouldDirty: true }
      )
    )
    await save(sheet)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(sheet.current.page).toBe('unloaded')

    // Nothing to write a second time, and the first one is still not on the page.
    act(() =>
      sheet.current.form.setValue('description', '', { shouldDirty: true })
    )
    await save(sheet)
    expect(sheet.current.page).toBe('unloaded')
    expect(sheet.current.form.getValues('files')).toHaveLength(1)
  })

  it('ends when the read after it fails, and says so', async () => {
    resource.update.mockResolvedValue(answer(4, 'My edit'))
    const sheet = await open()
    resource.get.mockRejectedValue(new Error('down'))
    type(sheet, 'My edit')
    await save(sheet)
    expect(sheet.current.isWriting).toBe(false)
    expect(sheet.current.form.formState.errors.root).toBeUndefined()
    expect(sheet.current.page).toBe('unloaded')
    expect(nameIn(sheet)).toBe('My edit')
  })

  it('can be done again on the new version after a conflict', async () => {
    resource.update.mockRejectedValueOnce(
      new PreconditionFailedError({
        type: 'about:blank',
        title: 'Precondition Failed',
        status: 412,
      })
    )
    resource.get.mockResolvedValue(answer(4, 'Theirs'))
    const sheet = await open()
    type(sheet, 'My edit')
    await save(sheet)
    await waitFor(() => expect(resource.get).toHaveBeenCalledTimes(2))
    expect(nameIn(sheet)).toBe('My edit')
    expect(sheet.current.form.formState.errors.root?.save?.message).toBe(
      'objects.saveError.newerVersion'
    )

    act(() => sheet.current.form.reset())
    await waitFor(() => expect(nameIn(sheet)).toBe('Theirs'))

    type(sheet, 'My edit')
    await save(sheet)
    expect(resource.update).toHaveBeenLastCalledWith(
      'id-1',
      { name: 'My edit' },
      { ifMatch: 4 }
    )
  })
})
