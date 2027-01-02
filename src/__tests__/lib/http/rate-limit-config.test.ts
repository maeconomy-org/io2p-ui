import { describe, it, expect, afterEach, vi } from 'vitest'

import { addressLimits, telemetryLimits } from '@/lib/http/rate-limit-config'

afterEach(() => vi.unstubAllEnvs())

describe('rate limit config', () => {
  it('defaults to the numbers the routes shipped with', () => {
    expect(addressLimits()).toEqual({ perIp: 300, global: 3000 })
    expect(telemetryLimits().perClient).toBe(60)
  })

  it('keeps the IP and global telemetry limits above the per-client one', () => {
    const { perClient, perIp, global } = telemetryLimits()
    expect(perIp).toBeGreaterThan(perClient)
    expect(global).toBeGreaterThan(perIp)
  })

  it('reads an override from the environment', () => {
    vi.stubEnv('TELEMETRY_RATE_LIMIT_PER_IP', '7')
    vi.stubEnv('ADDRESS_RATE_LIMIT_GLOBAL', '11')
    expect(telemetryLimits().perIp).toBe(7)
    expect(addressLimits().global).toBe(11)
  })

  it('ignores a value that is not a positive whole number', () => {
    vi.stubEnv('TELEMETRY_RATE_LIMIT_PER_IP', '0')
    vi.stubEnv('TELEMETRY_RATE_LIMIT_GLOBAL', 'lots')
    vi.stubEnv('ADDRESS_RATE_LIMIT_PER_IP', '-3')
    expect(telemetryLimits().perIp).toBe(300)
    expect(telemetryLimits().global).toBe(3000)
    expect(addressLimits().perIp).toBe(300)
  })
})
