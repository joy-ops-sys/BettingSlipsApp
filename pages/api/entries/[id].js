import { getServiceClient } from '../../../lib/supabase'
import { isAdmin } from '../../../lib/security'
import { normSport } from '../../../lib/board'

// Admin only (requires the x-admin-pin header).
// PATCH /api/entries/:id  { bet_status?, payout?, date?, sport? } — fix a slip
// DELETE /api/entries/:id                                       — remove a slip
// Players settle their own pending bets by uploading the settled slip instead.
export default async function handler(req, res) {
  const { id } = req.query
  if (!['PATCH', 'DELETE'].includes(req.method)) {
    res.setHeader('Allow', ['PATCH', 'DELETE'])
    return res.status(405).end(`Method ${req.method} Not Allowed`)
  }
  if (!isAdmin(req)) return res.status(401).json({ error: 'Admin only' })

  const supabase = getServiceClient()

  if (req.method === 'DELETE') {
    const { error } = await supabase.from('entries').delete().eq('id', id)
    if (error) return res.status(500).json({ error: error.message })
    return res.status(200).json({ deleted: true })
  }

  const { bet_status, payout, date, sport } = req.body || {}
  const updates = {}
  if (['won', 'lost', 'pending'].includes(bet_status)) updates.bet_status = bet_status
  if (payout !== undefined && payout !== '' && !isNaN(Number(payout))) updates.payout = Number(payout)
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) updates.date = date
  if (sport !== undefined) updates.sport = normSport(sport)
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nothing to update' })

  let { data, error } = await supabase.from('entries').update(updates).eq('id', id).select().single()
  if (error && 'sport' in updates && /sport/.test(error.message)) {
    delete updates.sport // sport column not added yet
    if (!Object.keys(updates).length) return res.status(400).json({ error: 'Run the sport column SQL in Supabase first' })
    ;({ data, error } = await supabase.from('entries').update(updates).eq('id', id).select().single())
  }
  if (error) return res.status(500).json({ error: error.message })
  return res.status(200).json({ entry: data })
}
