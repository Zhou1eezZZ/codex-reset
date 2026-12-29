import assert from 'node:assert/strict'
import { serve } from '../scripts/serve.mjs'
import { runBrowsers } from './browsers.mjs'
import { API, endpoints, parseResponse, attribution } from '../src/api.js'
import { forecast } from '../src/forecast.js'
import { describe } from '../src/presentation.js'

const server = process.env.SITE_URL ? null : await serve()
const base = server?.url || process.env.SITE_URL
const site = new URL(base)
const zones = { chromium: 'America/Los_Angeles', webkit: 'Asia/Tokyo', firefox: 'Europe/Berlin' }

try {
  await runBrowsers(async (browser, key) => {
    const mobile = key === 'webkit'
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
      locale: 'zh-CN',
      timezoneId: zones[key],
      reducedMotion: mobile ? 'reduce' : 'no-preference',
      colorScheme: key === 'firefox' ? 'dark' : 'light'
    })
    page.setDefaultTimeout(18_000)
    const errors = [],
      outside = new Set()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.origin !== site.origin) outside.add(request.url())
      else if (!url.pathname.startsWith(site.pathname)) errors.push('Outside site prefix: ' + url.pathname)
    })
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
    })
    const status = page.waitForResponse(API + endpoints.status)
    const history = page.waitForResponse(API + endpoints.history)
    const [index, s, h] = await Promise.all([page.goto(base), status, history])
    assert.ok(index.ok())
    const [info, list] = await Promise.all([s.json(), h.json()])
    const data = parseResponse('status', info)
    const entries = parseResponse('history', list)
    await page.locator('#hero[aria-busy=false]').waitFor()
    await page.locator('#refresh:not([loading])').waitFor()
    const now = Date.now()
    const result = forecast(data, entries, now)
    const view = describe(result, now)
    assert.equal(result.statusFresh, true)
    assert.equal(result.historyFresh, true)
    assert.equal(await page.locator('#hero').getAttribute('data-state'), result.state)
    assert.equal(await page.locator('#answer').textContent(), view.main + view.highlight + view.after)
    assert.equal(await page.locator('#notice').isVisible(), false)
    assert.equal(await page.locator('#pages').evaluate((el) => el.total), result.records.length)
    assert.equal(
      await page.locator('#records .post').first().getAttribute('data-record'),
      result.records[0].id
    )
    assert.equal(await page.locator('footer a').getAttribute('href'), attribution)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (view.due) {
      const formatted = new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit'
      }).format(view.due)
      assert.equal(await page.locator('#answer strong').textContent(), formatted)
      assert.equal(await page.locator('#deadline').evaluate((el) => el.target), view.due)
      if (view.evidence.url)
        assert.equal(await page.locator('#evidence grow-button').getAttribute('href'), view.evidence.url)
    }
    const first = result.records[0]
    await page.locator('#records .post').first().click()
    await page.getByRole('dialog').waitFor()
    if (first.url) assert.equal(await page.locator('#post-link').getAttribute('href'), first.url)
    await page.keyboard.press('Escape')
    await page.locator('#metric [value=gap]').click()
    assert.equal(await page.locator('#measure').textContent(), '重置间隔中位数')
    assert.deepEqual(
      [...outside].sort(),
      Object.values(endpoints)
        .map((p) => API + p)
        .sort()
    )
    assert.deepEqual(errors, [])
    console.log(
      zones[key],
      result.state,
      view.main + view.highlight + view.after,
      '·',
      result.records.length,
      'events ·',
      info.meta.generated_at
    )
  })
} finally {
  server?.close()
}
