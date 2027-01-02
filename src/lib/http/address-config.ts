/** How long the address proxy waits for HERE before it gives up. `ADDRESS_FETCH_TIMEOUT_MS`. */
export function addressFetchTimeoutMs(): number {
  const parsed = Number(process.env.ADDRESS_FETCH_TIMEOUT_MS)
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 5_000
}
