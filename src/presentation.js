import {
  date,
  shortDate,
  relativeDate,
  dateRange,
  clock,
  timestamp,
  weekday,
  duration,
  year,
  DAY
} from './time.js'
import { MIN_COMPARABLE } from './forecast.js'

// Keep status claims, date phrases and the meaning of the dial together.
// Neither a forecast nor its expiry is an execution record.
export function describe(result, now) {
  const { state, stats, signal: s } = result
  const regular = '下次常规重置'
  const banked = s?.type === 'banked'
  const title = banked ? '备用额度发放' : regular
  const since = stats.last === null ? '' : timestamp(stats.last, now)
  const age = stats.elapsed === null ? '—' : duration(stats.elapsed)
  const base = {
    title,
    due: null,
    fraction: 0,
    dialLabel: '距上次常规重置',
    dialText: age,
    dialNote: since,
    detailIcon: 'calendar',
    kind: state,
    highlight: '',
    after: '',
    evidence: null
  }
  if (state === 'scheduled') {
    return {
      ...base,
      phase: '已安排',
      main: relativeDate(s.due, now),
      highlight: clock(s.due),
      after: '前',
      detail: date(s.due, true) + ' · ' + weekday(s.due) + ' · 北京时间',
      due: s.due,
      fraction: (now - s.at) / (s.due - s.at),
      dialLabel: '距最晚时间',
      dialNote: '时　 分　 秒',
      evidence: s,
      reason:
        (banked ? '这次安排发放备用额度，可留待兑换。' : '这次有明确的常规重置安排。') +
        '公告发布于 ' +
        timestamp(s.at, now) +
        '，给出的窗口截至 ' +
        timestamp(s.due, now) +
        '（北京时间）。圆环显示这段时间已经过去的比例。'
    }
  }
  if (state === 'announced') {
    return {
      ...base,
      phase: '已安排',
      main: '时间待公布',
      detail: '已有公告，尚未给出具体时间。',
      evidence: s,
      reason: '已有公开安排，没有可用的截止时间。等待公告更新，不用历史推算补填。'
    }
  }
  if (state === 'pending') {
    return {
      ...base,
      phase: '待确认',
      main: '等待执行确认',
      detailIcon: 'clock',
      detail: timestamp(s.due, now) + ' 已过，暂未收到执行记录。',
      evidence: s,
      reason: '已到公告所给的时间上限，数据源尚未确认执行。不会把倒计时结束当成一次新重置。'
    }
  }
  if (state === 'watch') {
    const note = /^(?:next[ _-]?)?(\d{1,3})[ _-]?(?:h|hours?)$/i.exec(s.window)
    const caption = note ? '观测起 ' + note[1] + ' 小时内' : '预警窗口内'
    const intensity = s.level === 'strong' ? '较强' : '升高'
    return {
      ...base,
      phase: 'AI 预警',
      main: s.level === 'strong' ? '重置信号较强' : '重置信号升高',
      detailIcon: 'clock',
      detail: '预警有效至 ' + timestamp(s.until, now) + ' · 北京时间',
      fraction: s.chance === null ? 0 : s.chance / 100,
      due: null,
      dialLabel: s.chance === null ? '预警强度' : '预警概率',
      dialText: s.chance === null ? intensity : s.chance + '%',
      dialNote: caption,
      evidence: s,
      reason:
        '当前展示 Codex Resets 的 AI 预警，生成于 ' +
        timestamp(s.at, now) +
        '。' +
        (s.window ? '数据源标注的预测窗口为「' + s.window + '」。' : '') +
        '预警的有效期只表示该信号何时失效。'
    }
  }
  if (state === 'estimate') {
    const sameYear = year(stats.start) === year(stats.end)
    return {
      ...base,
      phase: '历史推算',
      main: dateRange(stats.start, stats.end, now),
      detail:
        (sameYear ? year(stats.start) : year(stats.start) + '–' + year(stats.end)) +
        ' 年 · 北京时间 · 参考 ' +
        stats.count +
        ' 个间隔',
      reason:
        '本轮已等待 ' +
        age +
        '。最近 ' +
        stats.gaps.length +
        ' 个间隔中，' +
        stats.count +
        ' 个比这更长。按这些样本推算，中间一半的日期范围为 ' +
        shortDate(stats.start, true) +
        ' 至 ' +
        shortDate(stats.end, true) +
        '。'
    }
  }
  if (state === 'stale') {
    const last = result.records[0]
    return {
      ...base,
      phase: '待同步',
      title: regular,
      main: '等待数据更新',
      detailIcon: 'wifi-off',
      detail: last
        ? '上次记录于 ' + timestamp(last.at, now) + ' · ' + (last.type === 'banked' ? '备用额度' : '常规重置')
        : '暂时无法核实下次重置时间。',
      dialLabel: '数据状态',
      dialText: '未同步',
      dialNote: '请稍后刷新',
      reason: '当前没有时效内的数据。仅保留历史记录，暂停展示可能失效的排期和推算。'
    }
  }
  return {
    ...base,
    phase: '暂无排期',
    main: '暂难推算',
    detailIcon: 'hourglass',
    detail: !result.historyFresh
      ? '暂缺近期的完整重置间隔。'
      : '本轮可比间隔不足 ' + MIN_COMPARABLE + ' 个，等待更多记录。',
    reason: '本轮可比间隔仅有 ' + stats.count + ' 个，或历史未能同步。暂时不给出预测日期。'
  }
}

export function excerpt(item) {
  if (
    item.kind === 'observed' &&
    /^Codex usage limits have been reset\.?\s*(?:Check your limits\.?)?$/i.test(item.text)
  )
    return '已观测到 Codex 使用额度重置。'
  return item.text || (item.kind === 'observed' ? '已记录额度变化' : '查看公告原文')
}

export function explainPattern(pattern, stats, mode) {
  const { total, bins } = pattern
  if (!total) return { label: '样本不足', headline: '—', note: '暂时没有可用的常规重置记录。' }
  if (total < MIN_COMPARABLE)
    return { label: '样本不足', headline: '—', note: '当前可用记录较少，暂不归纳重置规律。' }
  const peak = Math.max(...bins.map((bin) => bin.count))
  const top = bins.filter((b) => b.count === peak)
  if (mode === 'gap') {
    return {
      label: '重置间隔中位数',
      headline: duration(stats.median),
      note:
        '最近 ' + total + ' 个常规间隔中，' + stats.gaps.filter((g) => g < 3 * DAY).length + ' 个短于 3 天。'
    }
  }
  const most = top.length > 1 ? '出现次数并列最多的时段之一' : '出现最多的时段'
  return {
    label: most,
    headline: top[0].name,
    note: '最近 ' + total + ' 次常规重置中，有 ' + peak + ' 次在这个时段。'
  }
}
