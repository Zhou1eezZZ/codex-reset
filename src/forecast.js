import { DAY, MINUTE, hour } from './time.js'

export const SAMPLE = 30
export const MIN_COMPARABLE = 8
export const MAX_AGE = 15 * MINUTE
export const fresh = (snapshot, now) =>
  !!snapshot && snapshot.generated <= now + MINUTE && now - snapshot.generated < MAX_AGE

// The list and status endpoints have different CDN cache lifetimes. Keep
// both sources but count a single reset once, even if a post replaces an
// observation. Repeated announcements of the same type at one instant are
// treated as one event. Banked credits must not reset the regular clock.
export function mergeRecords(status, history, now) {
  const candidates = [...(history?.rows ?? [])]
  if (status?.latest) candidates.push(status.latest)
  const records = candidates
    .filter((item) => item.at <= now)
    .sort((a, b) => b.at - a.at || Number(b.kind === 'x_post') - Number(a.kind === 'x_post'))
  const ids = new Set(),
    instants = new Set()
  return records.filter((item) => {
    const key = item.type + '-' + item.at
    const id = item.id.replace(/^observed-/, '')
    if (ids.has(id) || instants.has(key)) return false
    ids.add(id)
    instants.add(key)
    return true
  })
}

function quantile(sorted, p) {
  const index = (sorted.length - 1) * p
  const lower = Math.floor(index)
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower)
}

// A conditional, empirical interval. The user has already waited "elapsed",
// so shorter intervals can no longer describe this wait. Do not move the
// anchor to the present or add another entire historical delay.
export function estimate(records, now) {
  const regular = records
    .filter((item) => item.type === 'regular' && item.at <= now)
    .sort((a, b) => b.at - a.at)
    .slice(0, SAMPLE + 1)
  const last = regular[0]?.at ?? null
  const elapsed = last === null ? null : now - last
  const gaps = regular
    .slice(1)
    .map((item, i) => regular[i].at - item.at)
    .filter((t) => t > 0)
    .sort((a, b) => a - b)
  const matches = gaps.filter((t) => t > elapsed)
  const enough = matches.length >= MIN_COMPARABLE
  return {
    last,
    elapsed,
    gaps,
    regular,
    count: matches.length,
    median: gaps.length ? quantile(gaps, 0.5) : null,
    start: enough ? last + quantile(matches, 0.25) : null,
    end: enough ? last + quantile(matches, 0.75) : null,
    center: enough ? last + quantile(matches, 0.5) : null
  }
}

export function forecast(status, history, now) {
  const records = mergeRecords(status, history, now)
  const stats = estimate(records, now)
  const statusFresh = fresh(status, now)
  const historyFresh = fresh(history, now)
  const schedule = status?.scheduled
  const watch = status?.watch
  const base = { records, stats, statusFresh, historyFresh }
  // A schedule is not evidence of a reset, even if its deadline is in the
  // past. An executed event with the same id does supersede a stale schedule.
  const confirmed =
    schedule &&
    records.some(
      (row) =>
        row.type === schedule.type &&
        (row.id.replace(/^observed-/, '') === schedule.id.replace(/^observed-/, '') ||
          (schedule.due !== null && row.at >= schedule.due && row.at > schedule.at))
    )
  if (statusFresh && schedule && schedule.at <= now && !confirmed) {
    const state = schedule.due === null ? 'announced' : schedule.due > now ? 'scheduled' : 'pending'
    return { ...base, state, signal: schedule }
  }
  if (
    statusFresh &&
    watch &&
    watch.at <= now &&
    now < watch.until &&
    (stats.last === null || watch.at > stats.last)
  ) {
    return { ...base, state: 'watch', signal: watch }
  }
  if (!statusFresh && !historyFresh) return { ...base, state: 'stale' }
  if (historyFresh && stats.start !== null) return { ...base, state: 'estimate' }
  return { ...base, state: 'unknown' }
}

export function distribution(stats, mode) {
  if (mode === 'hour') {
    const bins = Array.from({ length: 8 }, (_, i) => ({
      label: String(3 * i).padStart(2, '0'),
      name: String(3 * i).padStart(2, '0') + ':00–' + String((i + 1) * 3).padStart(2, '0') + ':00',
      count: 0
    }))
    const rows = stats.regular.slice(0, SAMPLE)
    for (const row of rows) bins[Math.floor(hour(row.at) / 3)].count++
    return { bins, total: rows.length }
  }
  const edges = [1, 2, 3, 4, 5, 7, 14, Infinity]
  const bins = edges.map((value, i) => {
    const from = edges[i - 1] ?? 0
    return {
      label: !i ? '<1' : value === Infinity ? '14+' : from + '–' + value,
      name: !i ? '不足 1 天' : value === Infinity ? '至少 14 天' : from + ' 至不足 ' + value + ' 天',
      count: 0
    }
  })
  for (const gap of stats.gaps) bins[edges.findIndex((t) => gap < t * DAY)].count++
  return { bins, total: stats.gaps.length }
}
