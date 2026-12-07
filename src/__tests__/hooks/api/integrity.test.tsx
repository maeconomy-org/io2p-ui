import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

const CP = { n: 4, treeSize: 50, logRoot: 'aa', stateRoot: 'bb' }

const client = {
  objects: { proof: vi.fn() },
  processes: { proof: vi.fn() },
  checkpoints: { consistency: vi.fn(), proof: vi.fn() },
}
const config = {
  current: { coreBaseUrl: 'https://node.test' } as object | null,
}

vi.mock('@/lib/io2p', () => ({ useIomClient: () => client }))
vi.mock('@/constants/client', () => ({
  getCachedConfig: () => config.current,
}))
vi.mock('io2p-client/verify', () => ({
  verifyEntityProof: vi.fn(async () => ({ ok: true, checkpoint: CP })),
  verifyConsistency: vi.fn(),
  verifyCheckpointProof: vi.fn(),
  sameCheckpoint: vi.fn(),
}))

import { useVerifyIntegrity } from '@/hooks/api/integrity'

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

async function runVerify(kind: 'object' | 'process') {
  const { result } = renderHook(() => useVerifyIntegrity(kind, 'id-1'), {
    wrapper,
  })
  act(() => result.current.mutate())
  await waitFor(() => expect(result.current.isIdle).toBe(false))
  await waitFor(() => expect(result.current.isPending).toBe(false))
  return result
}

describe('useVerifyIntegrity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    config.current = { coreBaseUrl: 'https://node.test' }
    client.objects.proof.mockResolvedValue({})
    client.processes.proof.mockResolvedValue({})
  })

  it('proves an object and pins its checkpoint under the core origin', async () => {
    const result = await runVerify('object')
    expect(result.current.data).toEqual({
      outcome: 'verified',
      checkpoint: CP,
      firstUse: true,
    })
    expect(client.objects.proof).toHaveBeenCalledWith('id-1')
    expect(client.processes.proof).not.toHaveBeenCalled()
    expect(
      JSON.parse(
        localStorage.getItem('io2p:checkpoint-pin:https://node.test') ?? 'null'
      )
    ).toEqual(CP)
  })

  it('asks the process route for a process', async () => {
    await runVerify('process')
    expect(client.processes.proof).toHaveBeenCalledWith('id-1')
    expect(client.objects.proof).not.toHaveBeenCalled()
  })

  it('keys the pin on the page origin when no config is cached', async () => {
    config.current = null
    await runVerify('object')
    expect(
      localStorage.getItem(`io2p:checkpoint-pin:${window.location.origin}`)
    ).not.toBeNull()
  })

  it('is pending while the proof loads', async () => {
    let answer: (value: object) => void = () => {}
    client.objects.proof.mockReturnValue(
      new Promise((resolve) => (answer = resolve))
    )
    const { result } = renderHook(() => useVerifyIntegrity('object', 'id-1'), {
      wrapper,
    })
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isPending).toBe(true))
    await act(async () => answer({}))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
  })

  it('reports a failed fetch as an error and pins nothing', async () => {
    client.objects.proof.mockRejectedValue(new Error('503'))
    const result = await runVerify('object')
    expect(result.current.isError).toBe(true)
    expect(localStorage.length).toBe(0)
  })
})
