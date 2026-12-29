import { HOUR, DAY } from '../src/time.js'

export const NOW = Date.parse('2026-12-31T15:15:00Z') // 23:15 in Beijing
export const iso = (ms) => new Date(ms).toISOString()
export const signalSource = {
  type: 'x_post',
  author: 'thsottiaux',
  url: 'https://x.com/thsottiaux/status/987654321'
}
export const item = (id, instant, type = 'regular') => ({
  id: String(id),
  reset_type: type,
  announced_at: iso(instant),
  text: 'Test message ' + id + '.',
  source: { ...signalSource, url: 'https://x.com/thsottiaux/status/' + id }
})
export function fixture(now = NOW) {
  const meta = { api_version: 'v1', generated_at: iso(now) }
  const data = Array.from({ length: 38 }, (_, i) =>
    item(700 - i, now - 12 * HOUR - i * (i < 14 ? 2 : 4) * DAY)
  )
  data.unshift(item(800, now - HOUR, 'banked'))
  data[1].text = 'An example with an angle bracket <b> and a break.\nThis is a new line.'
  const status = {
    data: {
      latest_reset: data[0],
      scheduled_reset: {
        ...item(900, now - 4 * HOUR),
        status: 'scheduled',
        scheduled_for: iso(now + 2 * HOUR),
        text: 'A public schedule.'
      },
      active_watch: null,
      stats: {
        total: data.length,
        last_reset_at: data[0].announced_at,
        days_since_last: 0,
        avg_interval_days: 4.5
      }
    },
    meta: { ...meta }
  }
  const history = { data, pagination: { has_more: false, next_cursor: null }, meta: { ...meta } }
  return { status, history }
}

export function watch(now = NOW) {
  return {
    level: 'strong',
    reset_chance_percent: 64,
    forecast_window: 'next_24_hours',
    observed_at: iso(now - HOUR),
    expires_at: iso(now + HOUR),
    source: signalSource,
    text: 'Observation in progress.'
  }
}
