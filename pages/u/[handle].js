import Link from 'next/link'
import SiteMeta from '../../components/SiteMeta'
import styles from '../../styles/Home.module.css'
import {
  oddsToDecimal, formatMoney, formatName, chicagoToday, longDate, monthStart, sportEmoji,
} from '../../lib/board'

const STATUS = {
  won: { label: 'Won', cls: 'statusWon' },
  lost: { label: 'Lost', cls: 'statusLost' },
  pending: { label: 'Pending', cls: 'statusPending' },
}

export async function getServerSideProps({ params, res }) {
  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
  const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
  const handle = String(params.handle || '').trim().replace(/^@+/, '')
  if (!/^[A-Za-z0-9_]{1,30}$/.test(handle)) return { notFound: true }

  // Names are stored with or without "@"; "_" is a wildcard in ilike, so filter exactly afterwards
  const q = `or=(name.ilike.${handle},name.ilike.@${handle})&order=date.desc,id.desc&limit=1000`
  const r = await fetch(`${SUPABASE_URL}/rest/v1/entries?${q}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  })
  const data = r.ok ? await r.json() : []
  const key = handle.toLowerCase()
  const entries = (Array.isArray(data) ? data : []).filter(e => String(e.name || '').replace(/^@+/, '').toLowerCase() === key)
  if (!entries.length) return { notFound: true }

  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
  const display = String(entries[0].name).replace(/^@+/, '')
  return { props: { handle: display, entries, today: chicagoToday() } }
}

export default function PlayerPage({ handle, entries, today }) {
  const won = entries.filter(e => e.bet_status === 'won')
  const lost = entries.filter(e => e.bet_status === 'lost')
  const total = won.reduce((s, e) => s + (Number(e.payout) || 0), 0)
  const month = monthStart(today)
  const monthTotal = won.filter(e => e.date >= month).reduce((s, e) => s + (Number(e.payout) || 0), 0)
  const settled = won.length + lost.length
  const winRate = settled ? Math.round((won.length / settled) * 100) : null
  const longest = won.reduce((b, e) => (!b || oddsToDecimal(e.odds) > oddsToDecimal(b.odds) ? e : b), null)
  const biggest = won.reduce((b, e) => (!b || Number(e.payout) > Number(b.payout) ? e : b), null)
  const sportCounts = {}
  entries.forEach(e => { if (e.sport) sportCounts[e.sport] = (sportCounts[e.sport] || 0) + 1 })
  const favSport = Object.entries(sportCounts).sort((a, b) => b[1] - a[1])[0]?.[0]

  const name = formatName(handle)
  const summary = `${formatMoney(total)} won · ${won.length} ${won.length === 1 ? 'win' : 'wins'}${longest ? ` · best hit ${longest.odds}` : ''}`
  const shareText = `My DailySlips page 💰\n${summary}\n\nThink you can top it? 👇\ndailyslips.app/u/${handle} #DailySlips`

  return (
    <>
      <SiteMeta title={`${name} on DailySlips`} description={summary} path={`/u/${handle}`} />

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand}>
            <span className={styles.logo}>DailySlips</span>
            <span className={styles.tagline}>Daily bet leaderboard</span>
          </Link>
          <Link href="/" className={styles.backLink}>‹ Board</Link>
        </div>
      </header>

      <main className={`${styles.container} ${styles.playerMain}`}>
        <section className={styles.playerHero}>
          <span className={styles.playerKicker}>Player</span>
          <h1 className={styles.playerName}>{name}</h1>
          <div className={styles.playerLinks}>
            <a href={`https://x.com/${handle}`} target="_blank" rel="noopener noreferrer">View on 𝕏 ↗</a>
            {favSport && <span>Plays mostly {sportEmoji(favSport)} {favSport}</span>}
          </div>
        </section>

        <div className={styles.statsGrid}>
          <div className={styles.stat}>
            <span className={`${styles.statValue} ${styles.green}`}>{formatMoney(total)}</span>
            <span className={styles.statLabel}>All-time won</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>{formatMoney(monthTotal)}</span>
            <span className={styles.statLabel}>This month</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>{won.length}</span>
            <span className={styles.statLabel}>Wins</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>{winRate === null ? '–' : winRate + '%'}</span>
            <span className={styles.statLabel}>Win rate</span>
          </div>
        </div>

        {(biggest || longest) && (
          <div className={styles.bestRow}>
            {biggest && (
              <div className={styles.bestCard}>
                <span className={styles.statLabel}>Biggest payout</span>
                <span className={`${styles.bestValue} ${styles.green}`}>{formatMoney(biggest.payout)}</span>
                <span className={styles.bestDesc}>{biggest.description}</span>
              </div>
            )}
            {longest && (
              <div className={styles.bestCard}>
                <span className={styles.statLabel}>Longest hit</span>
                <span className={`${styles.bestValue} ${styles.accent}`}>{longest.odds}</span>
                <span className={styles.bestDesc}>{longest.description}</span>
              </div>
            )}
          </div>
        )}

        <a className={styles.shareBtn} href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer">
          Share this page on 𝕏
        </a>

        <div className={styles.sectionLabel} style={{ marginTop: 24 }}>Recent slips</div>
        <section className={styles.board}>
          {entries.slice(0, 30).map(e => {
            const st = STATUS[e.bet_status] || STATUS.pending
            return (
              <div key={e.id} className={styles.slipRow}>
                <div className={styles.legInfo}>
                  <span className={styles.legSelection}>{sportEmoji(e.sport)} {e.description}</span>
                  <span className={styles.legMarket}>{longDate(e.date)} · {e.odds}</span>
                </div>
                <div className={styles.legMeta}>
                  <span className={styles.weekPayout} style={e.bet_status !== 'won' ? { color: 'var(--text2)' } : undefined}>
                    {e.bet_status === 'won' ? formatMoney(e.payout) : e.bet_status === 'pending' ? formatMoney(e.potential_payout) : formatMoney(e.stake)}
                  </span>
                  <span className={`${styles.legStatus} ${styles[st.cls]}`}>{st.label}</span>
                  {e.image_url && <a href={e.image_url} target="_blank" rel="noopener noreferrer" className={styles.linkBtn}>↗</a>}
                </div>
              </div>
            )
          })}
        </section>

        <footer className={styles.footer}>
          <Link href="/" className={styles.footerLink}>Back to the leaderboard</Link>
        </footer>
      </main>
    </>
  )
}
