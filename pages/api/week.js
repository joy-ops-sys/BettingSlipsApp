// GET /api/week                 → this week (Mon–Sun, Chicago time)
// GET /api/week?date=YYYY-MM-DD → the week containing that date
// GET /api/week?week=last       → last week (used for the Monday recap)
// GET /api/week?week=last&format=text → just the recap post as plain text
import { chicagoToday, addDays, weekStart, aggregateWeek, buildWeeklyPost } from '../../lib/board'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET'])
    return res.status(405).end(`Method ${req.method} Not Allowed`)
  }

  const today = chicagoToday()
  const requested = String(req.query.date || '')
  let ref = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : today
  if (req.query.week === 'last') ref = addDays(weekStart(today), -7)
  if (ref > today) ref = today

  const start = weekStart(ref)
  const end = addDays(start, 6)

  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/entries?date=gte.${start}&date=lte.${end}&order=payout.desc`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    )
    const data = await r.json()
    if (!r.ok) return res.status(500).json({ error: JSON.stringify(data) })

    const entries = Array.isArray(data) ? data : []
    const post = buildWeeklyPost(entries, start)

    res.setHeader('Cache-Control', 'no-store')
    if (req.query.format === 'text') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      return res.status(200).send(post)
    }
    return res.status(200).json({ start, end, ...aggregateWeek(entries), post })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
}
