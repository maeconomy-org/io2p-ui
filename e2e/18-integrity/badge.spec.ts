import { readFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'

import { expect, test } from '../fixtures/app'
import { createProcess, openProcess } from '../utils/process'
import {
  gotoList,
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

/** The badge of a checkpointed version before anybody pressed Verify. */
const RECORDED = 'Recorded, not checked'

const NAME = `e2e-${Date.now()}-integrity`
const PROCESS = `${NAME}-process`

const rowFor = (page: Page) =>
  page.getByTestId('data-table-row').filter({ hasText: NAME }).first()

async function openSheet(page: Page) {
  await gotoList(page, '/objects')
  await openObjectSheet(page, rowFor(page))
}

/** Any status may show: with a fast worker the checkpoint can land before the read. */
async function expectVerifyOnlyWhenCheckpointed(page: Page) {
  const badge = page.getByTestId('integrity-badge')
  await expect(badge).toHaveAccessibleName(
    /^Integrity: (Pending|Sealed|Recorded, not checked)$/
  )
  const checkpointed = (await badge.getAttribute('aria-label'))?.endsWith(
    RECORDED
  )
  await badge.click()
  await expect(page.getByTestId('integrity-verify')).toHaveCount(
    checkpointed ? 1 : 0
  )
  await expect(page.getByTestId('integrity-download-state')).toHaveCount(
    checkpointed ? 1 : 0
  )
}

async function savedJson(page: Page, testId: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(testId).click(),
  ])
  const path = await file.path()
  return {
    name: file.suggestedFilename(),
    body: JSON.parse(await readFile(path, 'utf8')),
  }
}

/** A plain loop, not `toPass`: what is waited on is the worker, and the retry hides the reason. */
async function waitForCheckpointed(page: Page): Promise<void> {
  const deadline = Date.now() + CHECKPOINT_WAIT_MS
  while (Date.now() < deadline) {
    await openSheet(page)
    const badge = page.getByTestId('integrity-badge')
    await expect(badge).toBeVisible()
    if ((await badge.getAttribute('aria-label'))?.includes(RECORDED)) {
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
  test('IB1: an object sheet shows the badge beside its name, and Verify only for a checkpoint', async ({
    page,
  }) => {
    await page.goto('/objects')
    const panel = await openCreateSheet(page)
    await panel.getByLabel(/name/i).first().fill(NAME)
    await saveSheet(page)
    await expect(sheet(page)).toBeHidden()

    await openSheet(page)
    await expect(sheet(page)).toHaveAccessibleName(NAME)
    await expectVerifyOnlyWhenCheckpointed(page)
  })

  test('IB3: a process sheet shows the badge too', async ({ page }) => {
    await createProcess(page, PROCESS, [NAME], NAME)
    await gotoList(page, '/processes')
    await openProcess(page, PROCESS)
    await expect(sheet(page)).toHaveAccessibleName(PROCESS)
    await expectVerifyOnlyWhenCheckpointed(page)
  })

  test('IB2: Verify pins the checkpoint, keeps it across a reload, and fails on a bad pin', async ({
    page,
  }) => {
    test.setTimeout(CHECKPOINT_WAIT_MS + 120_000)
    await waitForCheckpointed(page)

    await expect(await verify(page)).toHaveText(
      /^Verified\. The data of version \d+ matches checkpoint \d+\..*This is the first check/
    )

    await openSheet(page)
    // The worker may have written a checkpoint in between.
    await expect(await verify(page)).toHaveText(
      /^Verified\..*(remembers the same checkpoint|The log still holds everything)/
    )

    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) =>
        k.startsWith('io2p:checkpoint-pin:')
      )
      if (!key) throw new Error('no checkpoint pin in localStorage')
      const pin = JSON.parse(localStorage.getItem(key) ?? '{}')
      localStorage.setItem(
        key,
        JSON.stringify({
          ...pin,
          log: { ...pin.log, logRoot: '0'.repeat(64) },
        })
      )
    })
    await page.getByTestId('integrity-verify').click()
    await expect(page.getByTestId('integrity-result')).toHaveText(
      /^Checkpoint \d+ of this node .*Do not trust this data\.$/
    )
  })
  test('IB4: Download saves the state proof and the event proof as the node served them', async ({
    page,
  }) => {
    test.setTimeout(CHECKPOINT_WAIT_MS + 120_000)
    await waitForCheckpointed(page)
    await page.getByTestId('integrity-badge').click()

    const state = await savedJson(page, 'integrity-download-state')
    expect(state.name).toMatch(/^io2p-proof-[\w.-]+-cp\d+\.json$/)
    expect(state.body.status).toBe('checkpointed')
    expect(state.name).toContain(`-cp${state.body.checkpoint.n}.json`)
    expect(state.body).toHaveProperty('stateProof')
    expect(state.body).not.toHaveProperty('proof')

    const event = await savedJson(page, 'integrity-download-event')
    expect(event.name).toMatch(/^io2p-event-proof-[\w.-]+-v\d+-cp\d+\.json$/)
    expect(event.body.status).toBe('checkpointed')
    expect(event.name).toContain(`-v${event.body.event.version}-`)
    expect(event.body).toHaveProperty('proof')
  })
})
