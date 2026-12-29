import { MINUTE, parseTime } from './time.js'
import { fresh } from './forecast.js'

export const API = 'https://codex-resets.com/api/v1/'
export const endpoints = { status: 'status', history: 'resets?limit=100' }
export const attribution = 'https://codex-resets.com/'
const cacheKey = 'codex-reset:v1:'
const types = new Set(['regular', 'banked'])

function required(condition) {
  if (!condition) throw new TypeError('Unexpected Codex Resets response')
}

function instant(raw) {
  const time = parseTime(raw)
  required(time !== null)
  return time
}

// The only deep links rendered from third-party data are public X posts.
// Unrecognised URLs are discarded. Never interpolate API text into HTML.
export function permalink(value) {
  if (typeof value !== 'string') return null
  const result = value.match(
    /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([\w]{1,15}|i\/web)\/status\/(\d{1,24})(?:[?#].*)?$/i
  )
  return result ? 'https://x.com/' + result[1] + '/status/' + result[2] : null
}

function announcement(raw) {
  const kind = raw?.source?.type
  required(['observed', 'x_post'].includes(kind) && typeof raw.text === 'string')
  const author = raw.source.author
  const url = permalink(raw.source.url)
  const original = raw.text.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()
  const excerpt = original
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return {
    kind,
    url,
    original: original.length > 5000 ? original.slice(0, 5000) + '…' : original,
    author: kind === 'x_post' && /^[a-z0-9_]{1,15}$/i.test(author ?? '') ? '@' + author : null,
    text: excerpt.length > 146 ? excerpt.slice(0, 143).trimEnd() + '…' : excerpt
  }
}
function reset(raw) {
  required(
    typeof raw?.id === 'string' && raw.id.length > 0 && raw.id.length <= 64 && types.has(raw.reset_type)
  )
  return { ...announcement(raw), id: raw.id, type: raw.reset_type, at: instant(raw.announced_at) }
}
function scheduled(raw) {
  if (raw === null) return null
  required(raw?.status === 'scheduled')
  return { ...reset(raw), due: raw.scheduled_for === null ? null : instant(raw.scheduled_for) }
}
function watch(raw) {
  if (raw === null) return null
  required(['elevated', 'strong'].includes(raw?.level) && typeof raw.forecast_window === 'string')
  const chance = raw.reset_chance_percent
  required(chance === null || (Number.isInteger(chance) && chance >= 0 && chance <= 100))
  const at = instant(raw.observed_at),
    until = instant(raw.expires_at)
  required(at < until)
  return {
    ...announcement(raw),
    at,
    until,
    level: raw.level,
    chance,
    window: raw.forecast_window.trim().slice(0, 120)
  }
}

export function parseResponse(key, raw) {
  required(raw?.meta?.api_version === 'v1')
  const generated = instant(raw.meta.generated_at)
  const data = raw.data
  if (key === 'history') {
    required(Array.isArray(data) && data.length <= 100)
    return { generated, rows: data.map(reset), more: raw.pagination?.has_more === true }
  }
  required(key === 'status' && data && !Array.isArray(data))
  return {
    generated,
    latest: data.latest_reset === null ? null : reset(data.latest_reset),
    scheduled: scheduled(data.scheduled_reset),
    watch: watch(data.active_watch)
  }
}

export function retryTime(value, now) {
  const header = value?.trim()
  const delay = /^\d+$/.test(header ?? '') ? now + Number(header) * 1000 : Date.parse(header)
  return Number.isFinite(delay) && delay > now && delay < 8.64e15 ? delay : now + 5 * MINUTE
}

export async function fetchJSON(url, fetcher = fetch, timeout = 10_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetcher(url, {
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    })
    if (!response.ok) {
      const error = new Error('HTTP ' + response.status)
      if (response.status === 429 || response.headers.has('Retry-After'))
        error.retryAt = retryTime(response.headers.get('Retry-After'), Date.now())
      throw error
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey + key))
  } catch {
    return null
  }
}
function save(key, value) {
  try {
    localStorage.setItem(cacheKey + key, JSON.stringify(value))
  } catch {
    /* storage is optional */
  }
}

// Cache the two endpoints independently. A stale or malformed reply must
// never replace a newer one. A failed status call still permits live history.
export function createFeed({ fetcher = fetch, now = Date.now, onUpdate = () => {}, backupURL } = {}) {
  const storedRetry = read('retryAt')
  const state = {
    status: null,
    history: null,
    pending: false,
    issues: [],
    lastAttempt: 0,
    retryAt: Number.isFinite(storedRetry) ? storedRetry : 0
  }
  const keys = Object.keys(endpoints)
  let running = null,
    backup
  function accept(key, raw, cache) {
    const next = parseResponse(key, raw)
    if (next.generated > now() + MINUTE) throw new RangeError('Clock differs from source')
    if (next.generated < (state[key]?.generated ?? 0)) return false
    state[key] = next
    if (cache) save(key, raw)
    return true
  }
  for (const key of keys) {
    try {
      accept(key, read(key), false)
    } catch {
      /* first visit or a damaged cache */
    }
  }
  async function fallback() {
    const missing = state.issues.filter((key) => !fresh(state[key], now()))
    if (!backupURL || !missing.length) return
    try {
      backup ??= await fetchJSON(backupURL, fetcher, 3000)
      for (const key of missing) {
        try {
          accept(key, backup[key], false)
        } catch {
          /* the other half can still be valid */
        }
      }
    } catch {
      /* a partial or unavailable backup does not block retry */
    }
  }
  async function request(key) {
    try {
      const raw = await fetchJSON(API + endpoints[key], fetcher)
      if (!accept(key, raw, true)) state.issues.push(key)
    } catch (error) {
      if (error.retryAt) {
        state.retryAt = Math.max(state.retryAt, error.retryAt)
        save('retryAt', state.retryAt)
      }
      state.issues.push(key)
    }
    // A slow history feed must not delay an explicit schedule or a watch.
    if (key === 'status' && !state.history && (state.status?.scheduled || state.status?.watch)) onUpdate()
  }
  function refresh() {
    if (running) return running
    const limited = state.retryAt > now()
    state.pending = true
    state.issues = []
    state.lastAttempt = now()
    running = (async () => {
      if (limited) state.issues = [...keys]
      else await Promise.all(keys.map(request))
      if (state.issues.length) await fallback()
      state.pending = false
      running = null
      onUpdate()
      return state
    })()
    onUpdate()
    return running
  }
  return { state, refresh }
}
