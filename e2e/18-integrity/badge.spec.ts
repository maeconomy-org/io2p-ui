import type { Page } from '@playwright/test'

import { expect, test } from '../fixtures/app'
import {
  openCreateSheet,
  openObjectSheet,
  saveSheet,
  sheet,
} from '../utils/sheet'

/**
 * A checkpoint comes from io2p-core's worker, every `MERKLE_INTERVAL_MS` (300 s by default), so
 * IB2 waits up to one interval. Run the worker with `MERKLE_INTERVAL_MS=15000` to finish in
 * seconds; raise `E2E_CHECKPOINT_WAIT_MS` for a slower one.
 */
const CHECKPOINT_WAIT_MS = Number(process.env.E2E_CHECKPOINT_WAIT_MS || 360_000)

const NAME = `e2e-${Date.now()}-integrity`

const rowFor = (page: Page) =>
  page.getByTestId('data-table-row').filter({ hasText: NAME }).first()

async function openSheet(page: Page) {
  await page.goto('/objects')
  await expect(page.getByTestId('data-table')).toBeVisible()
  await openObjectSheet(page, rowFor(page))
}

/** A plain loop, not `toPass`: what is waited on is the worker, and the retry hides the reason. */
async function waitForCheckpointed(page: Page): Promise<void> {
  const deadline = Date.now() + CHECKPOINT_WAIT_MS
  while (Date.now() < deadline) {
    await openSheet(page)
    const badge = page.getByTestId('integrity-badge')
    await expect(badge).toBeVisible()
    if ((await badge.getAttribute('aria-label'))?.includes('Checkpointed')) {
      return
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(10_000)
  }
  throw new Error(
    `no checkpoint in ${CHECKPOINT_WAIT_MS} ms — is the io2p-core worker running?`
  )
}

async function verify(page: Page) {
  await page.getByTestId('integrity-badge').click()
  await page.getByTestId('integrity-verify').click()
  return page.getByTestId('integrity-result')
}

test.describe.configure({ mode: 'serial' })

test.describe('18 - integrity badge', () => {
  test('IB1: a new version is not checkpointed yet, so there is nothing to verify', async ({
    page,
  }) => {
    await page.goto('/objects')
    const panel = await openCreateSheet(page)
    await panel.getByLabel(/name/i).first().fill(NAME)
    await saveSheet(page)
    await expect(sheet(page)).toBeHidden()

    await openSheet(page)
    const badge = page.getByTestId('integrity-badge')
    await expect(badge).toHaveAccessibleName(/Integrity: (Pending|Sealed)/)

    await badge.click()
    await expect(
      page.getByText(/not in the event log yet|waits for the next checkpoint/)
    ).toBeVisible()
    await expect(page.getByTestId('integrity-verify')).toHaveCount(0)
  })

  test('IB2: Verify pins the checkpoint, keeps it across a reload, and fails on a bad pin', async ({
    page,
  }) => {
    test.setTimeout(CHECKPOINT_WAIT_MS + 120_000)
    await waitForCheckpointed(page)

    await expect(await verify(page)).toHaveText(
      /^Verified against checkpoint \d+\. This is the first check in this browser/
    )

    await openSheet(page)
    await expect(await verify(page)).toHaveText(
      /^Verified against checkpoint \d+\. It matches or extends/
    )

    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) =>
        k.startsWith('io2p:checkpoint-pin:')
      )
      if (!key) throw new Error('no checkpoint pin in localStorage')
      const pin = JSON.parse(localStorage.getItem(key) ?? '{}')
      localStorage.setItem(
        key,
        JSON.stringify({ ...pin, logRoot: '0'.repeat(64) })
      )
    })
    await page.getByTestId('integrity-verify').click()
    await expect(page.getByTestId('integrity-result')).toHaveText(
      /^Verification failed \(untrusted-checkpoint\)/
    )
  })
})
