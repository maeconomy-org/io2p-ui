/**
 * Verify is only about the screen when the sheet checks the very data it draws. The sheet, its
 * form, the queries and the check are real here; only the node and the proof math are not.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import type { ReactElement } from 'react'

import en from '@/messages/en.json'

const CP = { n: 4, treeSize: 50, logRoot: 'aa', stateRoot: 'bb' }

const node = vi.hoisted(() => {
  const resource = () => ({ get: vi.fn(), proof: vi.fn(), update: vi.fn() })
  return { objects: resource(), processes: resource() }
})
vi.mock('@/lib/io2p', () => {
  const waiting = () =>
    new Proxy({}, { get: () => () => new Promise(() => {}) })
  const over = (known: object, rest: object) =>
    new Proxy(rest, {
      get: (target, key) => Reflect.get(known, key) ?? Reflect.get(target, key),
    })
  const client = {
    objects: over(node.objects, waiting()),
    processes: over(node.processes, waiting()),
    checkpoints: { proof: async () => ({}) },
  }
  const all = over(client, new Proxy({}, { get: () => waiting() }))
  return { useIomClient: () => all }
})
vi.mock('io2p-client/verify', () => ({
  verifyEntityProof: async () => ({ ok: true, checkpoint: CP }),
  verifyConsistency: vi.fn(),
  verifyCheckpointProof: async () => ({
    ok: false,
    reason: 'not-checkpointed',
  }),
  sameCheckpoint: () => true,
}))
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ userId: 'u1' }),
}))
vi.mock('@/contexts/query-context', () => ({
  useAppConfig: () => ({ maxAttachmentSizeMB: 1024 }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/objects',
}))

import { EntitySheet } from '@/components/entity-sheet/entity-sheet'
import { ProcessSheet } from '@/components/entity-sheet/process-sheet'

const view = (value: string) => ({
  name: 'Wall',
  createdAt: 1,
  createdBy: 'u1',
  updatedAt: 1,
  properties: [{ id: 'p1', key: 'load', values: [{ id: 'v1', data: value }] }],
  files: [],
  parents: [],
  inputs: [],
  outputs: [],
})
const answer = (value: string, over: object = {}) => ({
  id: 'id-1',
  currentVersion: 3,
  permission: 'admin',
  integrity: {
    status: 'checkpointed',
    proven: { version: 3, checkpoint: 4 },
  },
  ...view(value),
  ...over,
})
const proof = (kind: string, value: string) => ({
  record: { entityType: kind, version: 3 },
  view: view(value),
})

function open(sheet: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {sheet}
      </NextIntlClientProvider>
    </QueryClientProvider>
  )
  return queryClient
}

const result = () => screen.findByTestId('integrity-result')

/** Leaves an unsaved name in the form. */
async function rename(name: string) {
  fireEvent.click(await screen.findByTestId('sheet-edit'))
  fireEvent.mouseDown(screen.getByTestId('sheet-tab-details'), { button: 0 })
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), {
    target: { value: name },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe.each([
  [
    'object',
    node.objects,
    () => <EntitySheet open onOpenChange={vi.fn()} entityId="id-1" />,
  ],
  [
    'process',
    node.processes,
    () => <ProcessSheet open onOpenChange={vi.fn()} processId="id-1" />,
  ],
])('the check in the %s sheet', (kind, resource, sheet) => {
  it('stays on the version that an open edit started from', async () => {
    resource.get.mockResolvedValue(answer('2 t'))
    resource.proof.mockResolvedValue({
      ...proof(kind, '2 t'),
      record: { entityType: kind, version: 4 },
    })
    const queryClient = open(sheet())
    await rename('My edit')

    resource.get.mockResolvedValue(
      answer('2 t', { name: 'Theirs', currentVersion: 4 })
    )
    // Not awaited: it also waits for the queries that this node never answers.
    act(() => void queryClient.invalidateQueries())
    await waitFor(() =>
      expect(
        queryClient
          .getQueryCache()
          .getAll()
          .map((query) => (query.state.data as { name?: string })?.name)
      ).toContain('Theirs')
    )
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue(
      'My edit'
    )
    expect(screen.getByRole('heading', { name: 'Wall' })).toBeInTheDocument()
    expect(screen.getByTestId('newer-version')).toHaveTextContent(
      'There is a newer version.'
    )

    fireEvent.click(screen.getByTestId('integrity-badge'))
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(await result()).toHaveTextContent(
      'You see version 3, and the proof is for version 4.'
    )
  })

  it('is not green beside an unsaved change', async () => {
    resource.get.mockResolvedValue(answer('2 t'))
    resource.proof.mockResolvedValue(proof(kind, '2 t'))
    open(sheet())
    await rename('My edit')
    expect(screen.getByTestId('newer-version')).toBeEmptyDOMElement()
    fireEvent.click(screen.getByTestId('integrity-badge'))
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(await result()).toHaveTextContent(
      'The saved version 3 matches checkpoint 4. Your unsaved changes on this page are not checked.'
    )
    expect(screen.getByTestId('integrity-badge')).toHaveTextContent(
      'Recorded, not checked'
    )

    // Without the change, the same check is about the page again.
    fireEvent.change(screen.getByDisplayValue('My edit'), {
      target: { value: 'Wall' },
    })
    expect(screen.getByTestId('integrity-badge')).toHaveTextContent('Verified')
  })

  it('is not green beside a save that did not load again', async () => {
    const flow = (id: string) => [{ id, ref: 'obj-1', properties: [] }]
    const flows = { inputs: flow('in-1'), outputs: flow('out-1') }
    resource.get.mockResolvedValueOnce(answer('2 t', flows))
    resource.get.mockRejectedValue(new Error('down'))
    resource.update.mockResolvedValue({})
    resource.proof.mockResolvedValue({
      ...proof(kind, '2 t'),
      view: { ...view('2 t'), ...flows },
    })
    open(sheet())
    await rename('Saved name')
    fireEvent.click(screen.getByTestId('sheet-save'))
    await screen.findByTestId('sheet-edit')
    expect(screen.getByText('Saved name')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('integrity-badge'))
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(await result()).toHaveTextContent(
      'Your last save is not loaded on this page yet, and it is not checked.'
    )
    expect(screen.getByTestId('integrity-badge')).not.toHaveTextContent(
      'Verified'
    )

    // The node did not keep the save: the same answer comes back, and the page shows it.
    resource.get.mockResolvedValue(answer('2 t', flows))
    fireEvent.click(screen.getByTestId('integrity-reload'))
    await waitFor(() =>
      expect(screen.getByTestId('integrity-badge')).toHaveTextContent(
        'Verified'
      )
    )
    expect(screen.queryByText('Saved name')).not.toBeInTheDocument()
  })

  it('is about the drawn value, also after the data is loaded again', async () => {
    resource.get
      .mockResolvedValueOnce(answer('9 false'))
      .mockResolvedValue(answer('2 true'))
    resource.proof.mockResolvedValue(proof(kind, '2 true'))
    open(sheet())

    expect(await screen.findByText('9 false')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('integrity-badge'))
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(await result()).toHaveTextContent('Do not trust it.')

    fireEvent.click(screen.getByTestId('integrity-reload'))
    expect(await screen.findByText('2 true')).toBeInTheDocument()
    expect(screen.queryByText('9 false')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('integrity-verify'))
    await waitFor(() =>
      expect(screen.getByTestId('integrity-badge')).toHaveTextContent(
        'Verified'
      )
    )
  })
})
