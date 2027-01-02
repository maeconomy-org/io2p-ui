import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createClient, type ObjectDTO } from 'io2p-client'

const fetched = vi.hoisted(() => vi.fn())

vi.mock('@/lib/io2p', () => {
  const client = createClient({
    baseUrl: 'https://node.test',
    getToken: async () => 'token',
    fetch: fetched,
  })
  return { useIomClient: () => client }
})
vi.mock('@/constants/client', () => ({
  getCachedConfig: () => ({ coreBaseUrl: 'https://node.test' }),
}))

import { useDownloadProof, useVerifyIntegrity } from '@/hooks/api/integrity'

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

const asked = () =>
  fetched.mock.calls.map(([input]) => String(input.url ?? input))

describe.each([
  ['object', 'objects'],
  ['process', 'processes'],
] as const)('the proof request of an %s', (kind, route) => {
  const url = `https://node.test/api/v1/${route}/id-1/proof?enrichFiles=false`

  beforeEach(() => {
    fetched.mockReset()
    fetched.mockImplementation(async () => Response.json({ status: 'sealed' }))
  })

  it('leaves the file details out for Verify', async () => {
    const shown = { id: 'id-1', currentVersion: 3 } as ObjectDTO
    const { result } = renderHook(() => useVerifyIntegrity(kind, shown), {
      wrapper,
    })
    act(() => result.current.run())
    await waitFor(() => expect(asked()).toContain(url))
  })

  it('leaves the file details out for the download', async () => {
    const { result } = renderHook(() => useDownloadProof(kind, 'id-1'), {
      wrapper,
    })
    act(() => result.current.mutate({ kind: 'state' }))
    await waitFor(() => expect(asked()).toEqual([url]))
  })
})
