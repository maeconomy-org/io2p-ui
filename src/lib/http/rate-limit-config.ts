function positiveInt(name: string, fallback: number): number {
  const parsed = Number(process.env[name])
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback
}

/**
 * Requests per 60 s window. Read per call so a test or an operator change takes effect without a
 * module reload; an invalid value falls back to the default rather than switching a limit off.
 */
export function telemetryLimits() {
  return {
    perClient: positiveInt('TELEMETRY_RATE_LIMIT_PER_CLIENT', 60),
    perIp: positiveInt('TELEMETRY_RATE_LIMIT_PER_IP', 300),
    global: positiveInt('TELEMETRY_RATE_LIMIT_GLOBAL', 3000),
  }
}

export function addressLimits() {
  return {
    perIp: positiveInt('ADDRESS_RATE_LIMIT_PER_IP', 300),
    global: positiveInt('ADDRESS_RATE_LIMIT_GLOBAL', 3000),
  }
}
