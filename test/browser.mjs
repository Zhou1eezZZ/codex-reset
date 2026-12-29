import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { PNG } from 'pngjs'
import { serve } from '../scripts/serve.mjs'
import { runBrowsers } from './browsers.mjs'
import { fixture, iso, item, watch, NOW } from './fixtures.mjs'
import { DAY, HOUR, MINUTE } from '../src/time.js'

const server = await serve()
const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const cases = []
function scenario(title, options, run) {
  cases.push({ title, options, run })
}
const base = server.url

async function scan(page, label) {
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe)
  const issues = await page.evaluate(async () => {
    const results = await window.axe.run(document, { resultTypes: ['violations'] })
    return results.violations.map((v) => [
      v.id,
      v.impact,
      v.nodes.length,
      v.nodes[0].target,
      v.nodes[0].failureSummary
    ])
  })
  assert.deepEqual(issues, [], label)
}
async function settled(page) {
  await page.locator('#hero[aria-busy=false]').waitFor()
  await page.locator('#refresh:not([loading])').waitFor()
  await page.evaluate(() => document.fonts.ready)
}
async function mock(browser, key, options, run) {
  const mobile = !!options.width && options.width < 681
  const page = await browser.newPage({
    viewport: { width: options.width || 1366, height: options.height || 900 },
    locale: 'zh-CN',
    colorScheme: options.scheme || 'light',
    timezoneId: options.zone || 'America/Los_Angeles',
    deviceScaleFactor: 1,
    hasTouch: mobile,
    isMobile: mobile && key !== 'firefox',
    reducedMotion: options.motion ? 'no-preference' : 'reduce'
  })
  const errors = []
  const requests = []
  page.setDefaultTimeout(7000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /content security policy/i.test(msg.text())) errors.push(msg.text())
  })
  const state = { raw: fixture(), fail: {}, snapshot: {}, now: NOW }
  const open = async () => {
    await page.goto(base)
    await settled(page)
  }
  const refresh = async () => {
    await page.locator('#refresh').click()
    await settled(page)
  }
  try {
    await page.clock.setFixedTime(NOW)
    await page.route('**/snapshot.json', (r) => r.fulfill({ json: state.snapshot }))
    await page.route('https://codex-resets.com/api/v1/**', async (route) => {
      const request = route.request(),
        url = request.url()
      const name = url.endsWith('status') ? 'status' : 'history'
      requests.push({ name, url, headers: request.headers() })
      if (state.fail[name] === 'offline') return route.abort()
      if (state.fail[name] === 429)
        return route.fulfill({
          status: 429,
          headers: { 'Retry-After': '120', 'Access-Control-Expose-Headers': 'Retry-After' },
          body: 'Rate limited'
        })
      if (state.fail[name] === 503) return route.fulfill({ status: 503, body: 'Unavailable' })
      return route.fulfill({ json: state.raw[name] })
    })
    await run({ browser, key, page, open, state, requests, refresh })
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

async function noOverflow(page, label) {
  const sizes = await page.evaluate(() => {
    const bad = []
    for (const el of document.querySelectorAll(
      'body,main,header,footer,#hero,.panel,.answer,.detail,.readout,.section-heading'
    )) {
      if (el.scrollWidth > el.clientWidth + 1)
        bad.push([el.id || el.className, el.scrollWidth, el.clientWidth])
    }
    return bad
  })
  assert.deepEqual(sizes, [], label)
}

async function checkFrame(page) {
  // Regression for bright yellow/green artefacts on composited WebKit
  // gradients, particularly at a 1x device pixel ratio.
  const screenshot = PNG.sync.read(await page.locator('#hero').screenshot())
  let anomalous = 0
  for (let i = 0; i < screenshot.data.length; i += 4) {
    const data = screenshot.data
    if (data[i + 1] > 200 && data[i + 1] - data[i + 2] > 75) anomalous++
  }
  assert.ok(anomalous < 10, 'Unexpected pixels in the hero: ' + anomalous)
}

scenario(
  'scheduled, linked sources, explanatory dialog, history and keyboard',
  {},
  async ({ page, open, requests, key }) => {
    await open()
    assert.deepEqual(requests.map((r) => r.name).sort(), ['history', 'status'])
    assert.ok(requests.every((r) => !r.headers.cookie && !r.headers.authorization))
    assert.equal(await page.locator('#answer').textContent(), '明天01:15前')
    assert.equal(await page.locator('#detail').textContent(), '2027 年 1 月 1 日 · 周五 · 北京时间')
    assert.equal(await page.locator('#deadline').evaluate((el) => el.remaining), 7200)
    assert.equal(
      await page.locator('#evidence grow-button').getAttribute('href'),
      'https://x.com/thsottiaux/status/900'
    )
    assert.equal(await page.locator('#total').innerText(), '共 39 条记录')
    assert.equal(await page.locator('#records li').count(), 4)
    assert.equal(await page.locator('#records time').first().textContent(), '12月31日22:15')
    assert.equal(await page.locator('footer a').getAttribute('href'), 'https://codex-resets.com/')
    await noOverflow(page, 'desktop')
    await checkFrame(page)
    if (key === 'chromium') await scan(page, 'desktop')
    await page.locator('#about button').press('Enter')
    await page.getByRole('dialog', { name: '我们如何预测重置？' }).waitFor()
    if (key === 'chromium') await scan(page, 'method')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.id === 'about')
    const post = page.locator('.post').nth(1)
    await post.locator('button').press('Enter')
    await page.getByRole('dialog', { name: '常规重置公告' }).waitFor()
    assert.ok((await page.locator('#post p').innerText()).includes('<b>'))
    assert.equal(await page.locator('#post b').count(), 0)
    assert.equal(await page.locator('#post-link').getAttribute('href'), 'https://x.com/thsottiaux/status/700')
    if (key === 'chromium') await scan(page, 'post')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.dataset.record === '700')
    const go = page.locator('#pages')
    await go.getByRole('button', { name: '下一页' }).click()
    assert.equal(await go.evaluate((el) => el.page), 2)
    await go.locator('input').fill('5')
    await go.locator('input').press('Enter')
    assert.equal(await go.evaluate((el) => el.page), 5)
    await page.locator('#filter grow-option[value=banked]').click()
    assert.equal(await page.locator('#records .post').count(), 1)
    assert.equal(await page.locator('#records .kind').first().innerText(), '备用额度')
    assert.equal(await go.evaluate((el) => el.page), 1)
    assert.ok(await go.isHidden())
    await page.locator('#filter').getByRole('radio', { name: '备用' }).press('ArrowLeft')
    assert.equal(await page.locator('#filter').evaluate((el) => el.value), 'regular')
    assert.equal(await page.locator('#total').innerText(), '共 38 条记录')
    await page.locator('#metric').getByRole('radio', { name: '时段' }).press('ArrowRight')
    assert.equal(await page.locator('#measure').textContent(), '重置间隔中位数')
    assert.equal(
      await page
        .locator('#chart b')
        .evaluateAll((cells) => cells.reduce((s, n) => s + Number(n.textContent), 0)),
      30
    )
  }
)

scenario(
  'mobile, read-only posts, touch, manual theme and OS fallback',
  { width: 390, height: 844, zone: 'Asia/Tokyo' },
  async ({ page, open, key }) => {
    await open()
    assert.equal(await page.locator('#answer').textContent(), '明天01:15前')
    await noOverflow(page, '390')
    await checkFrame(page)
    if (key === 'chromium') await scan(page, 'mobile light')
    const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
    assert.equal(await scheme(), 'light')
    await page.locator('#theme').tap()
    await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'dark')
    await page.reload()
    await settled(page)
    assert.equal(await scheme(), 'dark')
    await page.locator('#records .post').first().tap()
    await page.locator('#post[open]').waitFor({ state: 'attached' })
    await page.locator('#post [part=close]').tap()
    await page.locator('#filter grow-option[value=regular]').tap()
    if (key === 'chromium') await scan(page, 'mobile dark')
    await page.locator('#theme').tap()
    await page.waitForFunction(() => document.documentElement.dataset.growTheme === 'system')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'light')
    for (const width of [320, 360, 375, 390, 414, 430, 680, 681, 768, 845, 960, 1050, 1051, 1240, 1600]) {
      await page.setViewportSize({ width, height: 790 })
      await noOverflow(page, 'width ' + width)
    }
  }
)

scenario(
  'scheduled deadline, passed deadline and confirmed execution remain distinct',
  { width: 375, height: 810 },
  async ({ page, open, refresh, state }) => {
    const status = state.raw.status.data
    status.scheduled_reset.scheduled_for = iso(NOW + 3000)
    await open()
    assert.equal(await page.locator('#answer').textContent(), '今天23:15前')
    await page.clock.setFixedTime(NOW + 3700)
    // A resumed tab must not depend on a timer firing while it was hidden.
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await page.locator('#hero[data-state=pending]').waitFor()
    assert.ok(await page.locator('#deadline').isHidden())
    assert.equal(await page.locator('#total').innerText(), '共 39 条记录')
    status.latest_reset = item(900, NOW + 3200)
    status.scheduled_reset = null
    state.raw.status.meta.generated_at = iso(NOW + 3300)
    await refresh()
    await page.locator('#hero[data-state=estimate]').waitFor()
    assert.equal(await page.locator('#total').innerText(), '共 40 条记录')
    assert.equal(await page.locator('#records .post').first().getAttribute('data-record'), '900')
    state.raw.history.data.unshift(status.latest_reset)
    state.raw.history.meta.generated_at = iso(NOW + 3500)
    await refresh()
    assert.equal(await page.locator('#total').innerText(), '共 40 条记录')
  }
)

scenario(
  'fallback prediction, watch, no samples, banked and missing time',
  { width: 320, height: 700, zone: 'America/New_York', scheme: 'dark', motion: true },
  async ({ page, open, state, refresh, key }) => {
    const d = state.raw.status.data
    const schedule = d.scheduled_reset
    d.scheduled_reset = null
    await open()
    await page.locator('#hero[data-state=estimate]').waitFor()
    await noOverflow(page, 'small estimate')
    assert.match(await page.locator('#detail').innerText(), /个间隔/)
    if (key === 'chromium') await scan(page, 'estimate')
    d.active_watch = watch()
    await refresh()
    await page.locator('#hero[data-state=watch]').waitFor()
    assert.equal(await page.locator('#reading').textContent(), '64%')
    assert.ok(await page.locator('#deadline').isHidden())
    d.active_watch.expires_at = iso(NOW)
    await refresh()
    await page.locator('#hero[data-state=estimate]').waitFor()
    state.raw.history.data.length = 4
    await refresh()
    await page.locator('#hero[data-state=unknown]').waitFor()
    d.scheduled_reset = { ...schedule, reset_type: 'banked', scheduled_for: null }
    await refresh()
    await page.locator('#hero[data-state=announced]').waitFor()
    assert.equal(await page.locator('#next-label').textContent(), '备用额度发放')
    d.scheduled_reset.scheduled_for = iso(NOW + 6 * DAY)
    await refresh()
    await noOverflow(page, 'long countdown')
    assert.equal(await page.locator('#deadline').evaluate((el) => el.remaining), 6 * 86400)
    await checkFrame(page)
  }
)

scenario('rate limiting across reload and recovery', {}, async ({ page, open, state, requests, refresh }) => {
  state.fail.status = 429
  await open()
  assert.equal(requests.length, 2)
  assert.match(await page.locator('#notice').innerText(), /请求频繁/)
  assert.ok(await page.locator('#refresh').evaluate((el) => el.disabled))
  await page.reload()
  await settled(page)
  assert.equal(requests.length, 2)
  state.fail = {}
  await page.clock.setFixedTime(NOW + 121000)
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await refresh()
  assert.equal(requests.length, 4)
  assert.equal(await page.locator('#hero').getAttribute('data-state'), 'scheduled')
})

scenario(
  'stale, offline, retry and unsafe-source handling',
  { width: 390, scheme: 'dark' },
  async ({ page, open, state, refresh, key }) => {
    state.fail = { status: 'offline', history: 503 }
    state.snapshot = fixture(NOW - 3 * DAY)
    await open()
    await page.locator('#hero[data-state=stale]').waitFor()
    await page.locator('#notice').waitFor()
    assert.equal(await page.locator('#evidence a').count(), 0)
    assert.equal(await page.locator('#deadline').isVisible(), false)
    if (key === 'chromium') await scan(page, 'stale')
    state.fail = {}
    state.raw.history.data[0].source.url = 'javascript:alert(42)'
    state.raw.history.data[0].text = '<img src=x onerror=alert(12)>'
    await refresh()
    await page.locator('#hero[data-state=scheduled]').waitFor()
    assert.equal(await page.locator('#records li').first().locator('a').count(), 0)
    assert.equal(await page.locator('#records img').count(), 0)
    await page.locator('#records .post').first().click()
    assert.equal(await page.locator('#post p').textContent(), '<img src=x onerror=alert(12)>')
    assert.ok(await page.locator('#post-link').isHidden())
    await page.keyboard.press('Escape')
    state.fail = { status: 'offline', history: 503 }
    await page.reload()
    await settled(page)
    assert.match(await page.locator('#notice').innerText(), /暂时无法连接/)
    assert.equal(await page.locator('#hero').getAttribute('data-state'), 'scheduled')
    await page.clock.setFixedTime(NOW + 16 * MINUTE)
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await page.locator('#hero[data-state=stale]').waitFor()
  }
)

try {
  await runBrowsers(async (browser, key) => {
    let errors = 0
    for (const { title, options, run } of cases) {
      try {
        await mock(browser, key, options, run)
        console.log('  ✓', title)
      } catch (e) {
        errors++
        console.error('  ✗', title, e)
      }
    }
    assert.equal(errors, 0)
  })
} finally {
  server.close()
}
