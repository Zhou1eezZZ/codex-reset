// Absolute instants are epoch milliseconds. All wall-clock labels and day
// boundaries use a fixed UTC+08:00, including on a browser in another zone.
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
const zone = 8 * HOUR
const local = (ms) => new Date(ms + zone)
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const pad = (n) => String(n).padStart(2, '0')

export const dayIndex = (ms) => Math.floor((ms + zone) / DAY)
export const hour = (ms) => local(ms).getUTCHours()
export const weekday = (ms) => weekdays[local(ms).getUTCDay()]
export const clock = (ms) => pad(hour(ms)) + ':' + pad(local(ms).getUTCMinutes())
export const year = (ms) => local(ms).getUTCFullYear()

export function date(ms, showYear = false) {
  const d = local(ms)
  return (showYear ? year(ms) + ' 年 ' : '') + (d.getUTCMonth() + 1) + ' 月 ' + d.getUTCDate() + ' 日'
}

export function shortDate(ms, showYear = false) {
  const d = local(ms)
  return (showYear ? year(ms) + '年' : '') + (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日'
}

export function timestamp(ms, now) {
  return shortDate(ms, year(ms) !== year(now)) + ' ' + clock(ms)
}

export function relativeDate(ms, now) {
  const diff = dayIndex(ms) - dayIndex(now)
  return { 0: '今天', 1: '明天', 2: '后天' }[diff] ?? shortDate(ms)
}

export function dateRange(start, end, now) {
  if (dayIndex(start) === dayIndex(end)) return relativeDate(start, now)
  const a = local(start),
    b = local(end)
  if (a.getUTCMonth() === b.getUTCMonth() && year(start) === year(end))
    return shortDate(start) + '–' + b.getUTCDate() + '日'
  return shortDate(start) + '–' + shortDate(end)
}

export function duration(ms) {
  if (ms < MINUTE) return '不到 1 分钟'
  if (ms < HOUR) return Math.floor(ms / MINUTE) + ' 分钟'
  if (ms < DAY) return Math.floor(ms / HOUR) + ' 小时'
  const rest = Math.floor(ms / HOUR) % 24
  return Math.floor(ms / DAY) + ' 天' + (rest ? ' ' + rest + ' 小时' : '')
}

// Reject ambiguous dates instead of letting the browser assume local time.
// Also reject invalid calendar dates which Date.parse can silently roll over.
export function parseTime(raw) {
  if (typeof raw !== 'string') return null
  const parts = raw.match(
    /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/
  )
  if (!parts) return null
  const [, y, m, d] = parts.map(Number)
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null
  const value = Date.parse(raw)
  return Number.isFinite(value) ? value : null
}
