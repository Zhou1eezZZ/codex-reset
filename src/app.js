import { resolvedTheme, setTheme } from './grow.js'
import { createFeed, attribution } from './api.js'
import { forecast, distribution, MAX_AGE } from './forecast.js'
import { clock, date, dateRange, timestamp, shortDate, year, HOUR, MINUTE } from './time.js'
import { describe, excerpt, explainPattern } from './presentation.js'
import { createOrbit } from './orbit.js'

const $ = (selector) => document.querySelector(selector)
const historyList = $('#records'),
  page = $('#pages'),
  filter = $('#filter'),
  metric = $('#metric')
const hero = $('#hero'),
  deadline = $('#deadline'),
  refresh = $('#refresh')
const orbit = createOrbit()
const put = (target, text) => {
  const node = typeof target === 'string' ? $(target) : target
  if (node.textContent !== text) node.textContent = text
}
function make(tag, attributes = {}, text) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  if (text !== undefined) node.textContent = text
  return node
}
const icon = (name, size = 16) => make('grow-icon', { name, size })
const link = (href, cls) => make('grow-button', { href, variant: 'link', class: cls, target: '_blank' })
const localThemeKey = 'codex-reset:theme'
function reflectTheme() {
  const dark = resolvedTheme() === 'dark'
  const title = dark ? '切换浅色' : '切换深色'
  $('#theme').setAttribute('aria-label', title)
  $('#theme').title = title
  $('#theme grow-icon').name = dark ? 'sun' : 'moon'
  $('meta[name=theme-color]').content = getComputedStyle(document.documentElement)
    .getPropertyValue('--grow-canvas')
    .trim()
}
$('#theme').addEventListener('click', (event) => {
  const next = resolvedTheme() === 'dark' ? 'light' : 'dark'
  // Returning to the OS palette removes the override.
  const mode = next === resolvedTheme('system') ? 'system' : next
  try {
    if (mode === 'system') localStorage.removeItem(localThemeKey)
    else localStorage.setItem(localThemeKey, mode)
  } catch {}
  const box = event.currentTarget.getBoundingClientRect()
  setTheme(mode, { origin: { x: box.x + box.width / 2, y: box.y + box.height / 2 } })
})
window.addEventListener('grow-theme-change', reflectTheme)
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', reflectTheme)
reflectTheme()

const dialog = $('#method')
function showMethod() {
  dialog.showModal()
}
$('#about').addEventListener('click', showMethod)
let evidenceKey
function showEvidence(model) {
  const item = model.evidence
  const id = JSON.stringify(item ?? model.kind)
  if (id === evidenceKey) return
  evidenceKey = id
  const holder = $('#evidence')
  if (item) {
    const box = link(item.url || attribution, 'quote')
    const person = make('span', { class: 'author' }, item.author || 'Codex Resets')
    const literal = item.text.replace(/^(?:@[\w]+\s+)+/, '')
    const text = make('span', { class: 'quote-text', dir: 'auto' }, literal || '查看重置消息')
    const copy = make('span', { class: 'quote-copy' })
    copy.append(person, text)
    box.append(icon('quote', 17), copy, icon('diagonal', 15))
    box.title = literal || '查看来源'
    holder.replaceChildren(box)
  } else {
    const why = make('grow-button', { class: 'why', variant: 'link' })
    why.append(
      icon('info'),
      document.createTextNode(model.kind === 'estimate' ? '推算依据' : '预测说明'),
      icon('chevron', 14)
    )
    why.addEventListener('click', showMethod)
    holder.replaceChildren(why)
  }
}

function renderHero(result, now) {
  const model = describe(result, now)
  hero.dataset.state = model.kind
  hero.toggleAttribute('data-banked', model.evidence?.type === 'banked')
  put('#next-label', model.title)
  put('#phase span', model.phase)
  hero.toggleAttribute('data-dated', model.main.includes('月'))
  const answer = $('#answer')
  const answerKey = [model.main, model.highlight, model.after].join('|')
  if (answer.dataset.key !== answerKey) {
    answer.dataset.key = answerKey
    answer.replaceChildren(make('span', {}, model.main))
    if (model.highlight)
      answer.append(make('strong', {}, model.highlight), make('span', { class: 'suffix' }, model.after))
  }
  put('#detail', model.detail)
  $('.detail grow-icon').name = model.detailIcon
  showEvidence(model)
  put('#dial-label', model.dialLabel)
  put('#dial-note', model.dialNote)
  deadline.hidden = model.due === null
  if (model.due !== deadline.target) deadline.target = model.due
  deadline.toggleAttribute('data-long', model.due && model.due - now > 99 * HOUR)
  const reading = $('#reading')
  reading.hidden = !deadline.hidden
  put(reading, model.dialText)
  reading.toggleAttribute('data-long', model.dialText.length > 7)
  orbit(
    model.fraction,
    model.kind === 'scheduled' || (model.kind === 'watch' && model.evidence.chance !== null)
  )
  put('#reason', model.reason)
  const { start, end, count } = result.stats
  const compare = $('#comparison')
  compare.hidden = !result.historyFresh || start === null || model.kind === 'estimate'
  if (!compare.hidden)
    put(
      compare,
      '仅按本轮 ' +
        count +
        ' 个可比间隔推算，参考范围是 ' +
        dateRange(start, end, now) +
        '。这段范围只作对照，首页优先显示公开消息。'
    )
  const label = [model.title, model.phase, model.main, model.highlight, model.after, model.detail].join(' ')
  put('#announcement', label)
}

function showPost(item) {
  const detail = $('#post')
  const observed = item.kind === 'observed'
  detail.heading = (item.type === 'regular' ? '常规重置' : '备用额度') + (observed ? '记录' : '公告')
  put('#post .post-meta strong', item.author || '公开观测')
  put('#post time', date(item.at, true) + ' ' + clock(item.at) + ' · 北京时间')
  $('#post time').dateTime = new Date(item.at).toISOString()
  put('#post p', item.original || '当前仅保存了记录时间与来源，请查看原始消息。')
  put('#post small', observed ? '时间取自首次观测，原帖可能稍后发布。' : '原帖中的日期和时区沿用作者表述。')
  const button = $('#post-link')
  button.hidden = !item.url
  if (item.url) button.setAttribute('href', item.url)
  else button.removeAttribute('href')
  detail.showModal()
}

function row(item, now) {
  const li = make('li')
  const post = make('grow-button', { class: 'post', variant: 'link', 'aria-haspopup': 'dialog' })
  post.dataset.record = item.id
  post.addEventListener('click', () => showPost(item))
  const regular = item.type === 'regular'
  post.dataset.type = item.type
  const symbol = make('span', { class: 'symbol' })
  symbol.append(icon(regular ? 'history' : 'gift', 19))
  const body = make('span', { class: 'post-body' })
  const when = make(
    'time',
    { datetime: new Date(item.at).toISOString() },
    shortDate(item.at, year(now) !== year(item.at))
  )
  when.append(make('span', {}, clock(item.at)))
  const heading = make('span', { class: 'post-heading' })
  heading.append(when, make('span', { class: 'kind' }, regular ? '常规重置' : '备用额度'))
  const text = make('span', { class: 'post-summary', dir: 'auto' }, excerpt(item))
  body.append(heading, text)
  post.append(symbol, body)
  li.append(post)
  if (item.url) {
    const original = link(item.url, 'original')
    original.setAttribute('aria-label', '查看 ' + timestamp(item.at, now) + ' 的原帖')
    original.setAttribute('title', '在 X 查看原帖')
    original.append(icon('diagonal', 17))
    li.append(original)
  }
  return li
}

let rowsKey
function renderHistory(result, now) {
  const type = filter.value
  const items = result.records.filter((item) => type === 'all' || type === item.type)
  const count = items.length
  if (page.total !== count) page.total = count
  const from = (page.page - 1) * page.pageSize
  const visible = items.slice(from, from + page.pageSize)
  const key = year(now) + JSON.stringify(visible)
  if (key !== rowsKey) {
    rowsKey = key
    const id = document.activeElement?.dataset.record
    historyList.replaceChildren(...visible.map((item) => row(item, now)))
    if (id) {
      const next = [...historyList.querySelectorAll('[data-record]')].find((el) => el.dataset.record === id)
      ;(next || filter).focus({ preventScroll: true })
    }
  }
  const empty = $('#no-records')
  empty.hidden = !!count
  historyList.hidden = !count
  page.hidden = count <= page.pageSize
  put(
    empty,
    !feed.state.history
      ? '暂时无法读取历史记录。'
      : type === 'banked'
        ? '暂无备用额度记录。'
        : '暂无常规重置记录。'
  )
  const subset = feed.state.history?.more ? '近期 ' : '共 '
  put('#total', subset + count + ' 条记录')
}

let chartKey
function renderPattern(stats) {
  const mode = metric.value
  const pattern = distribution(stats, mode)
  const summary = explainPattern(pattern, stats, mode)
  const key = mode + JSON.stringify(pattern.bins) + summary.headline
  if (chartKey === key) return
  chartKey = key
  put('#measure', summary.label)
  put('#value', summary.headline)
  put('#caption', summary.note)
  put('#chart-context', mode === 'gap' ? '间隔按天计算' : '北京时间 · 24 小时制')
  const chart = $('#chart')
  chart.setAttribute('aria-label', pattern.bins.map((b) => b.name + ' ' + b.count + ' 次').join('，'))
  const max = Math.max(1, ...pattern.bins.map((b) => b.count))
  chart.replaceChildren(
    ...pattern.bins.map((bin, i) => {
      const cell = make('span', { class: 'bar-group', 'aria-hidden': 'true' })
      const bar = make('span', { class: 'bar' })
      bar.style.setProperty('--height', (bin.count / max) * 100 + '%')
      bar.style.setProperty('--index', i)
      bar.toggleAttribute('data-peak', bin.count === max)
      bar.toggleAttribute('data-zero', !bin.count)
      bar.append(make('b', {}, bin.count))
      cell.append(bar, make('span', { class: 'axis' }, bin.label))
      return cell
    })
  )
}

const feed = createFeed({ onUpdate: paint, backupURL: new URL('./snapshot.json', document.baseURI) })
function renderSync(now) {
  const { status, history, issues, pending, retryAt } = feed.state
  const limited = retryAt > now
  const asOf = status?.generated ?? history?.generated
  const notice = $('#notice')
  const offline = !navigator.onLine
  const cache = asOf ? timestamp(asOf, now) : ''
  const stale = asOf && now - asOf >= MAX_AGE
  const oldHistory = history && now - history.generated >= MAX_AGE
  let problem = ''
  if (limited) problem = '请求频繁，' + timestamp(retryAt, now) + ' 后可刷新。'
  else if (offline) problem = '网络已断开。'
  else if (issues.length === 2) problem = '暂时无法连接数据源。'
  else if (issues.includes('status')) problem = '排期同步失败。'
  else if (issues.includes('history')) problem = '历史记录同步失败。'
  else if (stale) problem = '数据源尚未更新。'
  else if (oldHistory) problem = '历史数据截至 ' + timestamp(history.generated, now) + '，请稍后刷新。'
  if (problem && asOf && (limited || offline || stale || issues.length)) {
    if (issues.length === 1) {
      const prior = feed.state[issues[0]]
      if (prior) problem += '这部分数据截至 ' + timestamp(prior.generated, now) + '。'
      else if (!limited) problem += '请稍后刷新。'
    } else problem += '当前显示 ' + cache + ' 的数据。'
  }
  notice.hidden = !problem
  put('#notice span', problem)
  $('.sync').dataset.state = problem ? 'warning' : pending ? 'syncing' : 'ok'
  put('#sync-prefix', pending || !asOf ? '' : stale ? '数据截至 ' : '更新于 ')
  put('#sync-text', pending ? '正在同步' : !asOf ? '未同步' : clock(asOf))
  $('.sync').title = asOf ? '数据截至 ' + cache + ' · 北京时间' : '正在读取数据'
  put(
    '#last-sync',
    '排期更新　' +
      (status ? timestamp(status.generated, now) : '暂无') +
      ' · 历史更新　' +
      (history ? timestamp(history.generated, now) : '暂无')
  )
  refresh.loading = pending
  refresh.disabled = limited
}

function paint() {
  const now = Date.now()
  renderSync(now)
  const { pending, status, history } = feed.state
  const loading = !status && !history && pending
  const waiting = !history && pending
  document.body.toggleAttribute('data-loading', loading)
  $('#board').setAttribute('aria-busy', String(waiting))
  hero.setAttribute('aria-busy', String(loading))
  if (loading) return
  const result = forecast(status, history, now)
  renderHero(result, now)
  if (waiting) return
  renderHistory(result, now)
  renderPattern(result.stats)
}

const automatic = 5 * MINUTE
let wakeTimer
function schedule() {
  clearTimeout(wakeTimer)
  if (document.hidden) return
  const now = Date.now()
  const { status, history, lastAttempt, retryAt, pending } = feed.state
  const boundaries = [
    status?.watch?.until,
    status?.scheduled?.due,
    status?.generated + MAX_AGE,
    history?.generated + MAX_AGE,
    retryAt
  ]
  const delay = Math.min(
    30_000,
    60_000 - (now % 60_000),
    ...boundaries.filter((t) => t > now).map((t) => t - now)
  )
  wakeTimer = setTimeout(wake, Math.max(20, delay + 10))
  if (!pending && navigator.onLine && now >= retryAt && now - lastAttempt >= automatic) sync()
}
function wake() {
  if (document.hidden) return
  paint()
  schedule()
}
function sync() {
  return feed.refresh().finally(schedule)
}
refresh.addEventListener('click', sync)
filter.addEventListener('change', () => {
  page.page = 1
  paint()
})
page.addEventListener('change', paint)
metric.addEventListener('change', paint)
deadline.addEventListener('expire', () => {
  // An expired timer is not proof of execution. Paint the waiting state
  // immediately, then ask the status endpoint for evidence.
  paint()
  if (navigator.onLine && Date.now() - feed.state.lastAttempt >= MINUTE) sync()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(wakeTimer)
  else wake()
})
window.addEventListener('offline', paint)
window.addEventListener('online', sync)
window.addEventListener('pageshow', wake)
sync()
