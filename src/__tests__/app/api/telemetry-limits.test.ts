// The real limiter, not a mock: what counts is which request header values share a bucket.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

import { POST } from '@/app/api/telemetry/route'

vi.mock('@/lib/observability/logger/server', () => ({
  ndjsonSink: { write: vi.fn() },
}))
vi.mock('@/lib/observability/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}))

const body = JSON.stringify({ records: [] })

function post(headers: Record<string, string>) {
  return new NextRequest('https://app.test/api/telemetry', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(body.length),
      ...headers,
    },
    body,
  })
}

let seq = 0
// A fresh address per case: the counters live in module memory.
const freshIp = () => `198.51.100.${(seq += 1)}`

describe('POST /api/telemetry limits', () => {
  beforeEach(() => {
    vi.stubEnv('TELEMETRY_RATE_LIMIT_PER_CLIENT', '3')
    vi.stubEnv('TELEMETRY_RATE_LIMIT_PER_IP', '6')
    vi.stubEnv('TELEMETRY_RATE_LIMIT_GLOBAL', '1000')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('limits one client address that changes its user-agent on each post', async () => {
    const ip = freshIp()
    const statuses: number[] = []
    for (let i = 0; i < 8; i += 1) {
      const res = await POST(
        post({ 'x-forwarded-for': ip, 'user-agent': `agent-${i}` })
      )
      statuses.push(res.status)
    }
    expect(statuses.slice(0, 6)).toEqual([204, 204, 204, 204, 204, 204])
    expect(statuses.slice(6)).toEqual([429, 429])
  })

  it('still limits one browser by its own, lower limit', async () => {
    const ip = freshIp()
    const statuses: number[] = []
    for (let i = 0; i < 5; i += 1) {
      const res = await POST(
        post({ 'x-forwarded-for': ip, 'user-agent': 'same' })
      )
      statuses.push(res.status)
    }
    expect(statuses).toEqual([204, 204, 204, 429, 429])
  })

  it('does not let a forged leftmost forwarded address mint a new bucket', async () => {
    const ip = freshIp()
    const statuses: number[] = []
    for (let i = 0; i < 8; i += 1) {
      const res = await POST(
        post({
          'x-forwarded-for': `10.9.9.${i}, ${ip}`,
          'user-agent': `agent-${i}`,
        })
      )
      statuses.push(res.status)
    }
    expect(statuses.slice(6)).toEqual([429, 429])
  })

  it('applies a global limit across addresses', async () => {
    vi.stubEnv('TELEMETRY_RATE_LIMIT_GLOBAL', '4')
    const statuses: number[] = []
    for (let i = 0; i < 40; i += 1) {
      const res = await POST(post({ 'x-forwarded-for': freshIp() }))
      statuses.push(res.status)
    }
    expect(statuses).toContain(429)
    expect(statuses.filter((s) => s === 204).length).toBeLessThanOrEqual(4)
  })
})
