// Shared leaderboard helpers — used by the page (pages/index.js)
// and the API (pages/api/board-post.js) so the X post is built the same way everywhere.

export function oddsToDecimal(oddsStr) {
  const n = parseFloat(oddsStr)
  if (isNaN(n)) return 0
  if (n > 0) return (n / 100) + 1
  if (n < 0) return (100 / Math.abs(n)) + 1
  return 1
}

export function formatMoney(n) {
  return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatName(name) {
  if (!name) return ''
  return '@' + String(name).trim().replace(/^@+/, '')
}

// Today's date in Chicago time as YYYY-MM-DD
export function chicagoToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
}

// Shift a YYYY-MM-DD string by n days
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// "Nov 18" style label for a YYYY-MM-DD string
export function shortDate(dateStr) {
  return new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

// "Wed, Nov 18" style label
export function longDate(dateStr) {
  return new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

// Builds the X post for one day's board. Always returns a post —
// when nothing was submitted it returns the "blank board / no slips" version.
export function buildBoardPost(entries, dateStr) {
  const list = Array.isArray(entries) ? entries : []
  const won = list.filter(e => e.bet_status === 'won')
  const pending = list.filter(e => e.bet_status === 'pending')
  const dollarTop = [...won].sort((a, b) => Number(b.payout) - Number(a.payout)).slice(0, 3)
  const oddsTop = [...won].sort((a, b) => oddsToDecimal(b.odds) - oddsToDecimal(a.odds)).slice(0, 3)
  const desc = e => (e.description ? ' · ' + e.description : '')

  let post = `💰 DAILYSLIPS — ${shortDate(dateStr)}\n\n`

  if (list.length === 0) {
    post += `🏆 TOP $ WON\n— No slips submitted\n\n`
    post += `🎲 LONGEST ODDS HIT\n— No slips submitted\n\n`
    post += `The board was wide open 👀 Cash a ticket, upload the slip, take the #1 spot.\n`
    post += `\ndailyslips.app #DailySlips #SportsBetting`
    return post
  }

  post += `🏆 TOP $ WON\n`
  if (dollarTop.length === 0) post += `— No winning slips yet\n`
  dollarTop.forEach((e, i) => {
    post += `${i + 1}. ${formatName(e.name)} — ${formatMoney(e.payout)} (${e.odds})${desc(e)}\n`
  })

  post += `\n🎲 LONGEST ODDS HIT\n`
  if (oddsTop.length === 0) post += `— No winning slips yet\n`
  oddsTop.forEach((e, i) => {
    post += `${i + 1}. ${formatName(e.name)} — ${e.odds} · ${formatMoney(e.payout)}${desc(e)}\n`
  })

  if (pending.length > 0) {
    post += `\n🔥 STILL PENDING\n`
    pending.slice(0, 3).forEach((e, i) => {
      post += `${i + 1}. ${formatName(e.name)} — ${e.odds}${desc(e)}\n`
    })
  }

  post += `\ndailyslips.app #DailySlips #SportsBetting`
  return post
}

// ── Weekly leaderboard ───────────────────────────────────

// Monday (YYYY-MM-DD) of the week containing dateStr — weeks run Monday to Sunday
export function weekStart(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z')
  const dow = d.getUTCDay() // 0 = Sunday
  return addDays(dateStr, dow === 0 ? -6 : 1 - dow)
}

// "Nov 16–22" or "Nov 30–Dec 6"
export function weekLabel(start) {
  const end = addDays(start, 6)
  const sm = shortDate(start).split(' ')[0]
  const em = shortDate(end).split(' ')[0]
  return sm === em ? `${shortDate(start)}–${end.slice(8).replace(/^0/, '')}` : `${shortDate(start)}–${shortDate(end)}`
}

// Groups a week's entries by player and ranks them by total winnings
export function aggregateWeek(entries) {
  const list = Array.isArray(entries) ? entries : []
  const players = {}
  list.filter(e => e.bet_status === 'won').forEach(e => {
    const key = String(e.name || '').trim().replace(/^@+/, '').toLowerCase()
    if (!key) return
    const p = players[key] || (players[key] = { name: String(e.name).trim().replace(/^@+/, ''), total: 0, wins: 0, best: null, slips: [] })
    p.total += Number(e.payout) || 0
    p.wins += 1
    p.slips.push(e)
    if (!p.best || oddsToDecimal(e.odds) > oddsToDecimal(p.best.odds)) p.best = e
  })
  const leaders = Object.values(players)
    .map(p => ({ ...p, total: Math.round(p.total * 100) / 100, slips: p.slips.sort((a, b) => b.payout - a.payout) }))
    .sort((a, b) => b.total - a.total || b.wins - a.wins)
  const won = list.filter(e => e.bet_status === 'won')
  const longest = won.reduce((best, e) => (!best || oddsToDecimal(e.odds) > oddsToDecimal(best.odds) ? e : best), null)
  return {
    leaders,
    longest,
    slips: list.length,
    wins: won.length,
    cashed: Math.round(won.reduce((s, e) => s + (Number(e.payout) || 0), 0) * 100) / 100,
  }
}

// The weekly recap X post
export function buildWeeklyPost(entries, start) {
  const w = aggregateWeek(entries)
  let post = `📅 DAILYSLIPS WEEKLY — ${weekLabel(start)}\n\n`

  if (w.slips === 0) {
    post += `🏆 TOP EARNERS\n— No slips submitted\n\n`
    post += `Nobody claimed the week 👀 New week, fresh board — cash a ticket and take the #1 spot.\n`
    post += `\ndailyslips.app #DailySlips #SportsBetting`
    return post
  }

  post += `🏆 TOP EARNERS\n`
  if (w.leaders.length === 0) post += `— No winning slips this week\n`
  w.leaders.slice(0, 3).forEach((p, i) => {
    post += `${i + 1}. ${formatName(p.name)} — ${formatMoney(p.total)} (${p.wins} ${p.wins === 1 ? 'win' : 'wins'})\n`
  })

  if (w.longest) {
    post += `\n🎲 LONGEST HIT OF THE WEEK\n`
    post += `${formatName(w.longest.name)} — ${w.longest.odds} · ${formatMoney(w.longest.payout)}${w.longest.description ? ' · ' + w.longest.description : ''}\n`
  }

  post += `\n📊 ${w.slips} ${w.slips === 1 ? 'slip' : 'slips'} · ${formatMoney(w.cashed)} cashed\n`
  post += `\nNew week, fresh board 👇\ndailyslips.app #DailySlips #SportsBetting`
  return post
}

// ── Sports ───────────────────────────────────────────────
export const SPORTS = [
  { id: 'NFL', emoji: '🏈' },
  { id: 'CFB', emoji: '🏈' },
  { id: 'NBA', emoji: '🏀' },
  { id: 'CBB', emoji: '🏀' },
  { id: 'WNBA', emoji: '🏀' },
  { id: 'MLB', emoji: '⚾' },
  { id: 'NHL', emoji: '🏒' },
  { id: 'Soccer', emoji: '⚽' },
  { id: 'UFC', emoji: '🥊' },
  { id: 'Boxing', emoji: '🥊' },
  { id: 'Golf', emoji: '⛳' },
  { id: 'Tennis', emoji: '🎾' },
  { id: 'Racing', emoji: '🏇' },
  { id: 'Multi', emoji: '🔀' },
  { id: 'Other', emoji: '🎟️' },
]
export const SPORT_IDS = SPORTS.map(s => s.id)
export function sportEmoji(id) {
  return (SPORTS.find(s => s.id === id) || {}).emoji || ''
}
const SPORT_ALIASES = {
  'college football': 'CFB', ncaaf: 'CFB', ncaafb: 'CFB',
  'college basketball': 'CBB', ncaab: 'CBB', ncaam: 'CBB', ncaaw: 'CBB', ncaamb: 'CBB',
  football: 'NFL', basketball: 'NBA', baseball: 'MLB', hockey: 'NHL',
  mma: 'UFC', 'horse racing': 'Racing', horses: 'Racing', 'mixed': 'Multi', parlay: 'Multi',
}
export function normSport(v) {
  if (!v) return null
  const s = String(v).trim().toLowerCase()
  return SPORT_IDS.find(id => id.toLowerCase() === s) || SPORT_ALIASES[s] || null
}

// ── Months / periods ─────────────────────────────────────
export function monthStart(dateStr) {
  return dateStr.slice(0, 8) + '01'
}
export function monthEnd(dateStr) {
  const [y, m] = dateStr.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${dateStr.slice(0, 8)}${String(last).padStart(2, '0')}`
}
export function addMonths(dateStr, n) {
  const [y, m] = dateStr.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 10)
}
export function monthLabel(dateStr) {
  return new Date(dateStr.slice(0, 8) + '15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

// Date range for a leaderboard period
export function periodRange(period, dateStr) {
  if (period === 'week') { const s = weekStart(dateStr); return { start: s, end: addDays(s, 6) } }
  if (period === 'month') return { start: monthStart(dateStr), end: monthEnd(dateStr) }
  if (period === 'all') return { start: null, end: null }
  return { start: dateStr, end: dateStr }
}

// Recap post for a week, month or all-time
export function buildLeadersPost(entries, period, dateStr) {
  if (period === 'week') return buildWeeklyPost(entries, weekStart(dateStr))
  const w = aggregateWeek(entries)
  const title = period === 'month'
    ? `🗓️ DAILYSLIPS MONTHLY — ${monthLabel(dateStr).split(' ')[0]}`
    : `👑 DAILYSLIPS ALL-TIME LEADERS`
  let post = `${title}\n\n`
  if (w.leaders.length === 0) {
    post += `🏆 TOP EARNERS\n— No winning slips yet\n\nThe #1 spot is wide open 👀\n\ndailyslips.app #DailySlips #SportsBetting`
    return post
  }
  post += `🏆 TOP EARNERS\n`
  w.leaders.slice(0, 5).forEach((p, i) => {
    post += `${i + 1}. ${formatName(p.name)} — ${formatMoney(p.total)} (${p.wins} ${p.wins === 1 ? 'win' : 'wins'})\n`
  })
  if (w.longest) {
    post += `\n🎲 LONGEST HIT\n${formatName(w.longest.name)} — ${w.longest.odds} · ${formatMoney(w.longest.payout)}${w.longest.description ? ' · ' + w.longest.description : ''}\n`
  }
  post += `\n📊 ${w.wins} winning ${w.wins === 1 ? 'slip' : 'slips'} · ${formatMoney(w.cashed)} cashed\n`
  post += `\nGet on the board 👇\ndailyslips.app #DailySlips #SportsBetting`
  return post
}

// Player page link
export function playerPath(name) {
  return '/u/' + encodeURIComponent(String(name || '').trim().replace(/^@+/, ''))
}
