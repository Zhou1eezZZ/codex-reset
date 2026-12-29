import { existsSync } from 'node:fs'
import { chromium, webkit, firefox } from 'playwright'

export async function runBrowsers(run) {
  let failures = 0
  for (const key of (process.env.BROWSERS || 'chromium').split(',')) {
    const engine = { chromium, webkit, firefox }[key]
    if (!engine) throw Error('Unknown browser ' + key)
    const channel =
      key === 'chromium'
        ? process.env.GROW_BROWSER_CHANNEL || (!existsSync(engine.executablePath()) ? 'chrome' : undefined)
        : undefined
    const browser = await engine.launch({ channel })
    try {
      console.log(key, browser.version())
      await run(browser, key)
    } catch (error) {
      console.error(error)
      failures++
    } finally {
      await browser.close()
    }
  }
  if (failures) throw Error(failures + ' browser suites failed')
}
