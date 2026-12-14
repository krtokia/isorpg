import type { Page } from 'playwright'
import type { Job } from '../shared/src/skills.js'
import type { Progress, ProgressStore } from '../server/src/progress.js'

export async function registerBrowserAccount(page: Page, id: string) {
  await page.locator('#auth-switch').click()
  await page.locator('#account-id').fill(id)
  await page.locator('#password').fill('1')
  await page.locator('#password-confirm').fill('1')
  await page.locator('#auth-submit').click()
  await page.locator('#roster').waitFor()
}

export async function createBrowserCharacter(page: Page, name: string, job: Job, capture?: string) {
  await page.locator('.empty-slot').first().click()
  await page.locator('#name-input').fill(name)
  if (capture) await page.screenshot({ path: capture })
  await page.locator('[data-job="' + job + '"]').click()
  for (const stat of job === 'keeper' ? ['힘', '체력'] : ['마력', '마나']) {
    const button = page.getByRole('button', { name: stat + ' 올리기', exact: true })
    for (let i = 0; i < 6; i++) await button.click()
  }
  await page.locator('#creation-submit').click()
  await page.locator('#character-slots').getByText(name, { exact: true }).waitFor()
}

export async function enterBrowserFixture(page: Page, url: string, name: string, store: ProgressStore,
    progress?: Progress, job: Job = 'keeper', capture?: string) {
  await page.goto(url)
  if (await page.evaluate(() => !!localStorage.getItem('isorpg.session'))) await page.locator('#logout').click()
  await registerBrowserAccount(page, name)
  await createBrowserCharacter(page, name, progress?.job ?? job, capture)
  if (progress) store.write({ name, owner: name.toLowerCase(), slot: 0 }, progress)
  await page.locator('#start-character').click()
  await page.locator('#hud-name').filter({ hasText: name }).waitFor()
}
