import { useEffect, useState } from 'react'
import Link from 'next/link'
import styles from '../styles/Home.module.css'
import { playerPath } from '../lib/board'

// Shared top bar: logo, Players, My profile (the handle this phone last submitted with), Submit
export default function SiteHeader({ onSubmit, active = '' }) {
  const [me, setMe] = useState('')

  useEffect(() => {
    const read = () => { try { setMe(localStorage.getItem('ds_handle') || '') } catch {} }
    read()
    window.addEventListener('ds-handle', read)
    return () => window.removeEventListener('ds-handle', read)
  }, [])

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link href="/" className={styles.brand}>
          <span className={styles.logo}>DailySlips</span>
          <span className={styles.tagline}>Daily bet leaderboard</span>
        </Link>
        <nav className={styles.headerNav}>
          <Link href="/players" className={`${styles.navLink} ${active === 'players' ? styles.navLinkActive : ''}`}>Players</Link>
          {/* "Me" — your profile if this phone knows your handle, otherwise Players so you can pick yourself */}
          <Link href={me ? playerPath(me) : '/players?me=1'} className={`${styles.meBtn} ${active === 'me' ? styles.navLinkActive : ''}`} aria-label="My profile">
            <span className={styles.meDot}>{me ? me.replace(/^@+/, '').slice(0, 1).toUpperCase() : '?'}</span>
            <span className={styles.meText}>My profile</span>
            <span className={styles.meShort}>Me</span>
          </Link>
          {onSubmit && <button className={styles.submitBtn} onClick={onSubmit}>+ Submit slip</button>}
        </nav>
      </div>
    </header>
  )
}
