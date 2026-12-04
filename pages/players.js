import { useEffect, useState } from 'react'
import Link from 'next/link'
import SiteMeta from '../components/SiteMeta'
import SiteHeader from '../components/SiteHeader'
import styles from '../styles/Home.module.css'
import { formatMoney, formatName, oddsToDecimal, playerPath } from '../lib/board'

// Everyone who has a settled slip on DailySlips, ranked by all-time winnings, with search
export default function PlayersPage() {
  const [players, setPlayers] = useState(null)
  const [error, setError] = useState(false)
  const [q, setQ] = useState('')
  const [pickMe, setPickMe] = useState(false)

  useEffect(() => {
    try { setPickMe(new URLSearchParams(window.location.search).get('me') === '1' && !localStorage.getItem('ds_handle')) } catch {}
    fetch('/api/leaders?period=all')
      .then(r => r.json())
      .then(data => {
        const map = {}
        ;(data.entries || []).forEach(e => {
          const name = String(e.name || '').trim().replace(/^@+/, '')
          if (!name) return
          const key = name.toLowerCase()
          const p = map[key] || (map[key] = { name, total: 0, wins: 0, slips: 0, best: null })
          p.slips += 1
          if (e.bet_status === 'won') {
            p.total += Number(e.payout) || 0
            p.wins += 1
            if (!p.best || oddsToDecimal(e.odds) > oddsToDecimal(p.best)) p.best = e.odds
          }
        })
        setPlayers(Object.values(map).sort((a, b) => b.total - a.total || b.wins - a.wins))
      })
      .catch(() => setError(true))
  }, [])

  const term = q.trim().replace(/^@+/, '').toLowerCase()
  const shown = (players || []).map((p, i) => ({ ...p, rank: i + 1 })).filter(p => !term || p.name.toLowerCase().includes(term))

  return (
    <>
      <SiteMeta title="Players — DailySlips" description="Every player on the DailySlips leaderboard, ranked by all-time winnings." path="/players" />
      <SiteHeader active="players" />

      <main className={`${styles.container} ${styles.playerMain}`}>
        <section className={styles.playerHero}>
          <span className={styles.playerKicker}>All-time</span>
          <h1 className={styles.playerName}>Players</h1>
        </section>

        {pickMe && (
          <div className={styles.boardNote} style={{ margin: '0 0 12px' }}>
            Find your handle below, open your profile, and tap <b>This is me</b>. The Me button will take you straight there after that.
          </div>
        )}

        <div className={styles.searchWrap}>
          <span aria-hidden="true">@</span>
          <input
            className={styles.searchInput}
            type="search"
            placeholder="Find a player"
            autoCapitalize="none"
            autoCorrect="off"
            value={q}
            onChange={e => setQ(e.target.value)}
            aria-label="Search players"
          />
        </div>

        <section className={styles.board}>
          {error ? (
            <div className={styles.empty}>
              <span className={styles.emptyTitle}>Couldn&apos;t load players</span>
              <span className={styles.emptySub}>Check your connection and try again.</span>
            </div>
          ) : !players ? (
            <>
              <div className={styles.skeleton} />
              <div className={styles.skeleton} />
              <div className={styles.skeleton} />
            </>
          ) : shown.length === 0 ? (
            <div className={styles.empty}>
              <span className={styles.emptyTitle}>{term ? `No player matching "${q.trim()}"` : 'No players yet'}</span>
              <span className={styles.emptySub}>Players show up here after their first settled slip.</span>
            </div>
          ) : (
            shown.slice(0, 100).map(p => (
              <Link key={p.name} href={playerPath(p.name)} className={`${styles.entry} ${styles.playerRow}`}>
                <span className={styles.entryRow}>
                  <span className={styles.rank}>{p.rank}</span>
                  <span className={styles.entryInfo}>
                    <span className={styles.entryName}>{formatName(p.name)}</span>
                    <span className={styles.entryDesc}>{p.wins} {p.wins === 1 ? 'win' : 'wins'}{p.best ? ` · best hit ${p.best}` : ''}</span>
                  </span>
                  <span className={styles.entryMeta}>
                    <span className={`${styles.mainVal} ${p.total ? styles.green : ''}`}>{formatMoney(p.total)}</span>
                    <span className={styles.subVal}>all-time won</span>
                  </span>
                  <span className={styles.chevron} aria-hidden="true">›</span>
                </span>
              </Link>
            ))
          )}
        </section>

        <footer className={styles.footer}>
          <Link href="/" className={styles.footerLink}>Back to the leaderboard</Link>
        </footer>
      </main>
    </>
  )
}
