// GET /api/leaders?period=week|month|all&date=YYYY-MM-DD
// Returns the period's date range and its entries; the page ranks players (and filters by sport).
import { chicagoToday, periodRange } from '../../lib/board'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const COLUMNS = 'id,name,odds,stake,payout,potential_payout,description,bet_status,date,image_url,sport'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET'])
    return res.status(405).end(`Method ${req.method} Not Allowed`)
  }
  const period = ['week', 'month', 'all'].includes(req.query.period) ? req.query.period : 'week'
  const today = chicagoToday()
  let date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? req.query.date : today
  if (date > today) date = today
  const { start, end } = periodRange(period, date)

  const headers = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
  let filter = start ? `date=gte.${start}&date=lte.${end}` : ''
  // All-time only needs settled winners and losers
  if (period === 'all') filter = 'bet_status=in.(won,lost)'

  try {
    const entries = await fetchAll(`${SUPABASE_URL}/rest/v1/entries?${filter}&order=date.desc,id.desc`, headers)
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({ period, start, end, entries })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
}

// Reads past Supabase's 1,000-row page limit
async function fetchAll(base, headers) {
  const out = []
  for (let offset = 0; offset < 50000; offset += 1000) {
    let r = await fetch(`${base}&select=${COLUMNS}&limit=1000&offset=${offset}`, { headers })
    let data = await r.json()
    if (!r.ok && JSON.stringify(data).includes('sport')) {
      // sport column not added yet
      r = await fetch(`${base}&select=${COLUMNS.replace(',sport', '')}&limit=1000&offset=${offset}`, { headers })
      data = await r.json()
    }
    if (!r.ok) throw new Error(JSON.stringify(data))
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}
