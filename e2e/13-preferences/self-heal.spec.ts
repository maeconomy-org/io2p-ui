import { expect, test } from '../fixtures/app'
import { PREF_COOKIE, localeOnlyCookie, setLanguage } from '../utils/language'
import { patchPreferences } from '../utils/preferences'

/**
 * The cookie is a HINT. This file covers the case where the account contradicts
 * it — a language chosen on another device, landing on a FULL page load.
 *
 * `first-paint.spec.ts` covers the other half: honouring the hint before `/me`
 * has answered. `14-auth/locale-on-login.spec.ts` covers the same contradiction
 * arriving through the login form, where the navigation is a client one.
 *
 * Everything here writes ACCOUNT state, which outlives the run, so the language
 * goes back to English at the end of every test.
 */

test.describe('13 - preferences / self heal', () => {
  // The API, not `setLanguage`: when this case fails the page paints English from its cookie while
  // the account says Dutch, and that helper reads "already English" and leaves the account Dutch.
  test.afterEach(async ({ page }) => {
    await page.goto('/objects')
    await patchPreferences(page, { locale: { app: 'en' } })
  })

  /**
   * UNPROVEN. The runner and refresh code was changed in the hope of fixing this (a dropped
   * `router.refresh()` is asked again), but no run has shown that it was the cause, and the case
   * was last measured to leave the shared account in Dutch when it failed. Turn it on only after
   * one real run is green on a fresh account.
   */
  test.fixme('a language the cookie does not know applies without a manual reload', async ({
    page,
    context,
  }) => {
    // English FIRST, explicitly. This case's whole premise is that the account contradicts the
    // cookie, and `setLanguage` returns early when the language is already the one asked for — so
    // on a run that inherited a Dutch account the switch below wrote nothing, the contradiction
    // never existed, and the case passed. It assumed a default, which is the one thing §4.13 says
    // no spec may do. Measured: alternating start locales gave alternating results.
    await setLanguage(page, 'en')
    await setLanguage(page, 'nl')

    // `PreferenceSync` is the only writer of this cookie and it rewrites it
    // whenever a mounted page disagrees. Seeding while `/settings` is still up
    // hands the value straight back to that effect, so leave the app first.
    await page.goto('about:blank')

    // Only the language field, so the load starts from the same place a first
    // login does: the account says Dutch and this browser has never heard it.
    await context.addCookies([
      { ...PREF_COOKIE, value: localeOnlyCookie('en') },
    ])

    const response = await page.goto('/objects')
    expect((await response?.text()) ?? '').toContain('lang="en"')

    // The navbar is a Client Component, so it reads the catalogue the ROOT
    // LAYOUT shipped. That is the half a client navigation cannot correct, and
    // the half the user saw stay English while the page heading turned Dutch.
    await expect(page.getByRole('link', { name: 'Objecten' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl')
  })
})
