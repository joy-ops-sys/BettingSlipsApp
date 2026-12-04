// Sends a push to the admin's phone through ntfy (free app: ntfy.sh).
// Set NTFY_TOPIC in Vercel to the topic name you subscribed to in the ntfy app.
// If it isn't set, nothing is sent.
import { formatMoney, sportEmoji } from './board'

export async function notifySlip(entry, { settled = false } = {}) {
  const topic = process.env.NTFY_TOPIC
  if (!topic || !entry) return
  const name = '@' + String(entry.name || '').replace(/^@+/, '')
  const status = entry.bet_status
  const result = status === 'won'
    ? `✅ Won ${formatMoney(entry.payout)}`
    : status === 'lost'
      ? '❌ Lost'
      : `⏳ Pending · to win ${formatMoney(entry.potential_payout)}`
  const lines = [
    `${result} (${entry.odds})`,
    `${sportEmoji(entry.sport)} ${entry.description || ''}`.trim(),
    `Board: ${entry.date}`,
  ]
  if (entry.manual_fields) lines.push(`⚠️ Typed in by player: ${entry.manual_fields.replace(/,/g, ', ')}`)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  try {
    await fetch('https://ntfy.sh/', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic,
        title: settled ? `Bet settled: ${name}` : `New slip: ${name}`,
        message: lines.join('\n'),
        tags: [status === 'won' ? 'moneybag' : status === 'lost' ? 'x' : 'hourglass'],
        click: 'https://dailyslips.app',
      }),
    })
  } catch {
    // Alerts are best-effort — never block a submission
  } finally {
    clearTimeout(timer)
  }
}
