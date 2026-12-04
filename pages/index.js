import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import SiteMeta from '../components/SiteMeta'
import styles from '../styles/Home.module.css'
import {
  oddsToDecimal, formatMoney, formatName, chicagoToday, addDays,
  shortDate, longDate, buildBoardPost, weekStart, weekLabel,
  buildLeadersPost, aggregateWeek, monthStart, monthLabel, addMonths, sportEmoji, playerPath, SPORTS,
} from '../lib/board'

const STATUS_CONFIG = {
  won:     { label: 'Won',     emoji: '✅', cls: 'statusWon' },
  lost:    { label: 'Lost',    emoji: '❌', cls: 'statusLost' },
  pending: { label: 'Pending', emoji: '⏳', cls: 'statusPending' },
  void:    { label: 'Void',    emoji: '➖', cls: 'statusLost' },
}

const TABS = [
  { id: 'dollars', label: 'Biggest wins' },
  { id: 'odds',    label: 'Longest odds' },
  { id: 'pending', label: 'Pending' },
]

// What to tell the user when a slip can't be read
const UPLOAD_HELP = {
  not_a_slip: {
    title: "That doesn't look like a bet slip",
    tips: [
      'Upload a screenshot of the bet itself from your sportsbook app (FanDuel, DraftKings, etc.).',
      'Open My Bets → Settled, tap the bet, and screenshot that screen.',
      "Photos of a TV, a score, or a group chat won't work.",
    ],
  },
  missing_details: {
    title: "We couldn't find the odds or bet amount",
    tips: [
      'Make sure the odds, wager and payout are all visible in the screenshot.',
      "Don't crop off the top or bottom of the slip.",
      'For parlays, expand the bet so every leg shows.',
    ],
  },
  unreadable: {
    title: 'The slip was hard to read',
    tips: [
      'Use a screenshot instead of a photo of your screen.',
      'Zoom out so the whole slip fits on one screen.',
      'Avoid blurry, dim or glare-covered images.',
    ],
  },
  old_slip: {
    title: 'This bet settled too long ago',
    tips: [
      'Only bets that settled today can go on the board.',
      'Bets that settled yesterday can be submitted until 10am CT.',
      'Screenshot from My Bets → Settled so the settled date shows.',
    ],
  },
  window_closed: {
    title: "Yesterday's window has closed",
    tips: [
      "Slips that settled yesterday had to be in by 10am CT — yesterday's board is final.",
      'Bets that settle today can be submitted until 10am CT tomorrow.',
    ],
  },
  heic: {
    title: "This photo format can't be opened here",
    tips: [
      'Take a regular screenshot instead (on iPhone: side button + volume up).',
      'Or upload from your phone — iPhones convert HEIC photos automatically.',
      'Or save the image as JPG or PNG and try again.',
    ],
  },
  bad_format: {
    title: "This file type isn't supported",
    tips: [
      'Upload a JPG or PNG screenshot of your bet slip.',
      "PDFs, videos and screen recordings won't work.",
    ],
  },
  too_large: {
    title: 'That image is too large',
    tips: [
      'Crop the screenshot down to just the bet slip.',
      'Use a screenshot rather than a full-resolution photo.',
    ],
  },
  ai_busy: {
    title: 'The slip reader is busy right now',
    tips: [
      'Wait about 30 seconds and try the same screenshot again.',
      "Your slip wasn't rejected — this one is on our end.",
    ],
  },
  ai_timeout: {
    title: 'Reading the slip took too long',
    tips: [
      'Try again — it usually works on the second try.',
      'Very tall screenshots take longer, so crop to just the slip.',
    ],
  },
  ai_unavailable: {
    title: "The slip reader isn't working right now",
    tips: [
      'Try again in a few minutes.',
      "Your slip wasn't rejected — this one is on our end.",
    ],
  },
  network: {
    title: "Couldn't reach DailySlips",
    tips: [
      'Check your Wi-Fi or cell signal.',
      'Then try the same screenshot again.',
    ],
  },
  no_image: {
    title: 'No image was received',
    tips: ['Pick the screenshot again — the upload may have been interrupted.'],
  },
  unknown: {
    title: 'Something went wrong reading that slip',
    tips: [
      'Try the same screenshot again.',
      'If it keeps failing, take a fresh screenshot from My Bets → Settled.',
    ],
  },
}

const HTTP_CODE = { 413: 'too_large', 415: 'bad_format', 504: 'ai_timeout', 502: 'ai_unavailable', 503: 'ai_busy' }

function codedError(code, message) {
  const err = new Error(message || code)
  err.code = code
  return err
}

// Shrinks the image and converts it to JPEG before upload.
// Smaller uploads are faster, stay under size limits, and turn HEIC into something the reader accepts.
function prepareImage(file) {
  return new Promise((resolve, reject) => {
    const name = (file.name || '').toLowerCase()
    const isHeic = /heic|heif/.test(file.type) || /\.(heic|heif)$/.test(name)
    if (!file.type.startsWith('image/') && !isHeic) {
      return reject(codedError('bad_format'))
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const MAX = 2000
        const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight))
        const w = Math.round(img.naturalWidth * scale)
        const h = Math.round(img.naturalHeight * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
        URL.revokeObjectURL(url)
        resolve({ dataUrl, base64: dataUrl.split(',')[1], mediaType: 'image/jpeg' })
      } catch (e) {
        URL.revokeObjectURL(url)
        reject(codedError('unreadable'))
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(codedError(isHeic ? 'heic' : 'bad_format'))
    }
    img.src = url
  })
}

// Reads a JSON response, or turns a non-JSON error page (e.g. "Request Entity Too Large") into a coded error
async function readJson(r) {
  const text = await r.text()
  try {
    return JSON.parse(text)
  } catch {
    throw codedError(HTTP_CODE[r.status] || 'unknown', `Unexpected response (${r.status})`)
  }
}

const EMPTY_FORM = { name: '', odds: '', stake: '', payout: '', description: '', betStatus: 'won', legs: [], boardDate: '', scanToken: '', locked: {} }

const SUBMIT_ERRORS = {
  duplicate: "You've already submitted this slip.",
  numbers_changed: 'The odds, bet and payout have to match your slip. Close this and upload the slip again.',
  scan_required: 'Your scan expired. Close this and upload the slip again.',
}

export default function Home() {
  const today = chicagoToday()
  const [selectedDate, setSelectedDate] = useState(today)
  const [entries, setEntries] = useState([])
  const [tab, setTab] = useState('dollars')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [expandedEntry, setExpandedEntry] = useState(null)
  const [view, setView] = useState('day') // day | week | month | all
  const [periodData, setPeriodData] = useState(null)
  const [periodLoading, setPeriodLoading] = useState(false)
  const [periodError, setPeriodError] = useState(false)
  const [sport, setSport] = useState('') // '' = all sports
  const [editing, setEditing] = useState(null) // admin edit form for one slip
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editError, setEditError] = useState('')

  const [showForm, setShowForm] = useState(false)
  const [scanStep, setScanStep] = useState('idle') // idle | scanning | error | confirm | done
  const [scanError, setScanError] = useState(null)  // { code, message }
  const [imagePreview, setImagePreview] = useState(null)
  const [imageBase64, setImageBase64] = useState(null)
  const [mediaType, setMediaType] = useState('image/jpeg')
  const [form, setForm] = useState(EMPTY_FORM)
  const [status, setStatus] = useState({ msg: '', type: '' })
  const [submitting, setSubmitting] = useState(false)

  const [isAdmin, setIsAdmin] = useState(false)
  const [showAdminLogin, setShowAdminLogin] = useState(false)
  const [adminPin, setAdminPin] = useState('')
  const [adminError, setAdminError] = useState('')
  const [adminKey, setAdminKey] = useState('')
  const [copied, setCopied] = useState(false)
  const [shareText, setShareText] = useState('')
  const [settledNote, setSettledNote] = useState(false)

  const [installPrompt, setInstallPrompt] = useState(null)
  const [showInstallBanner, setShowInstallBanner] = useState(false)
  const [isIOS, setIsIOS] = useState(false)
  const fileRef = useRef()

  const isToday = selectedDate === today

  useEffect(() => {
    fetchEntries(today)
    const ios = /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase())
    const standalone = window.navigator.standalone
    let dismissed = false
    try { dismissed = localStorage.getItem('ds_install_dismissed') === '1' } catch {}
    if (ios && !standalone && !dismissed) { setIsIOS(true); setShowInstallBanner(true) }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault()
      setInstallPrompt(e)
      if (!dismissed) setShowInstallBanner(true)
    })
    // Stay signed in as admin for this browser tab
    let savedPin = ''
    try { savedPin = sessionStorage.getItem('ds_admin') || '' } catch {}
    if (savedPin) verifyAdmin(savedPin, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function fetchEntries(date) {
    setLoading(true)
    setLoadError(false)
    setExpandedEntry(null)
    try {
      const url = date && date !== today ? `/api/entries?date=${date}` : '/api/entries'
      const r = await fetch(url)
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'Load failed')
      setEntries(data.entries || [])
    } catch (e) {
      console.error(e)
      setEntries([])
      setLoadError(true)
    }
    setLoading(false)
  }

  async function fetchPeriod(period, date) {
    setPeriodLoading(true)
    setPeriodError(false)
    setExpandedEntry(null)
    try {
      const r = await fetch(`/api/leaders?period=${period}&date=${date}`)
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'Load failed')
      setPeriodData(data)
    } catch (e) {
      console.error(e)
      setPeriodData(null)
      setPeriodError(true)
    }
    setPeriodLoading(false)
  }

  function reload(date = selectedDate, v = view) {
    if (v === 'day') fetchEntries(date)
    else fetchPeriod(v, date)
  }

  function goToDate(date) {
    if (!date) return
    if (date > today) date = today
    setSelectedDate(date)
    reload(date)
  }

  function step(n) {
    if (view === 'week') return goToDate(addDays(selectedDate, 7 * n))
    if (view === 'month') return goToDate(addMonths(selectedDate, n))
    return goToDate(addDays(selectedDate, n))
  }

  function switchView(v) {
    if (v === view) return
    setView(v)
    setExpandedEntry(null)
    setEditing(null)
    if (v !== 'day') setPeriodData(null)
    reload(selectedDate, v)
  }

  const inSport = e => !sport || e.sport === sport
  const dayEntries = entries.filter(e => (!e.date || e.date === selectedDate) && inSport(e))
  const won = entries.filter(e => e.bet_status === 'won' && inSport(e))
  const pending = entries.filter(e => e.bet_status === 'pending' && inSport(e))
  const sportSource = view === 'day' ? entries : (periodData?.entries || [])
  const sportsHere = SPORTS.filter(s => s.id === sport || sportSource.some(e => e.sport === s.id))

  // ── Admin edits ──────────────────────────────────────────

  function startEdit(entry) {
    setEditing({
      id: entry.id,
      date: entry.date || selectedDate,
      bet_status: entry.bet_status,
      payout: entry.bet_status === 'pending' ? '' : String(entry.payout ?? ''),
      sport: entry.sport || '',
    })
    setConfirmDelete(false)
    setEditError('')
  }

  async function saveEdit() {
    if (!editing) return
    setEditError('')
    try {
      const body = { date: editing.date, bet_status: editing.bet_status, sport: editing.sport || null }
      if (editing.bet_status === 'pending') body.payout = 0
      else if (editing.payout !== '') body.payout = Number(editing.payout)
      const r = await fetch(`/api/entries/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': adminKey },
        body: JSON.stringify(body),
      })
      const data = await readJson(r)
      if (!r.ok) throw new Error(data.error || 'Save failed')
      setEditing(null)
      reload()
    } catch (err) {
      setEditError(err.message)
    }
  }

  async function deleteEntry() {
    if (!editing) return
    if (!confirmDelete) return setConfirmDelete(true)
    setEditError('')
    try {
      const r = await fetch(`/api/entries/${editing.id}`, { method: 'DELETE', headers: { 'x-admin-pin': adminKey } })
      const data = await readJson(r)
      if (!r.ok) throw new Error(data.error || 'Delete failed')
      setEditing(null)
      setConfirmDelete(false)
      reload()
    } catch (err) {
      setEditError(err.message)
    }
  }

  function sortedEntries() {
    if (tab === 'dollars') return [...won].sort((a, b) => b.payout - a.payout)
    if (tab === 'odds') return [...won].sort((a, b) => oddsToDecimal(b.odds) - oddsToDecimal(a.odds))
    return [...pending].sort((a, b) => oddsToDecimal(b.odds) - oddsToDecimal(a.odds))
  }

  // ── Upload flow ──────────────────────────────────────────

  function openUpload() {
    setShowForm(true)
    setScanStep('idle')
    fileRef.current?.click()
  }

  function pickAnother() {
    setScanStep('idle')
    setScanError(null)
    setImagePreview(null)
    setImageBase64(null)
    if (fileRef.current) {
      fileRef.current.value = ''
      fileRef.current.click()
    }
  }

  function showScanError(code, message) {
    setScanError({ code: UPLOAD_HELP[code] ? code : 'unknown', message })
    setScanStep('error')
  }

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setShowForm(true)
    setScanError(null)
    setStatus({ msg: '', type: '' })
    setScanStep('scanning')

    let prepared
    try {
      prepared = await prepareImage(file)
    } catch (err) {
      setImagePreview(null)
      return showScanError(err.code || 'unknown')
    }
    setImagePreview(prepared.dataUrl)
    setImageBase64(prepared.base64)
    setMediaType(prepared.mediaType)

    let parsed
    try {
      const r = await fetch('/api/read-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: prepared.base64,
          mediaType: prepared.mediaType,
          clientDate: new Date().toLocaleDateString('en-CA'),
        }),
      })
      parsed = await readJson(r)
      if (!r.ok || parsed.error) {
        return showScanError(parsed.code || HTTP_CODE[r.status] || 'unknown', parsed.error)
      }
      if (parsed.date_error) return showScanError('old_slip', parsed.date_error)
    } catch (err) {
      return showScanError(err.code || 'network', err.message)
    }

    let savedHandle = ''
    try { savedHandle = localStorage.getItem('ds_handle') || '' } catch {}
    setForm(f => ({
      ...f,
      name: f.name || savedHandle,
      odds: parsed.odds || '',
      stake: parsed.stake || '',
      payout: parsed.payout || '',
      description: parsed.description || '',
      betStatus: ['won', 'lost', 'pending'].includes(parsed.bet_status) ? parsed.bet_status : 'won',
      legs: Array.isArray(parsed.legs) ? parsed.legs : [],
      boardDate: parsed.board_date || '',
      scanToken: parsed.scan_token || '',
      locked: parsed.locked || {},
    }))
    setScanStep('confirm')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.name.replace(/^@/, '').trim()) return setStatus({ msg: 'Add your X handle so we can tag you.', type: 'err' })
    if (!form.odds) return setStatus({ msg: 'Add the odds (e.g. +450).', type: 'err' })
    if (!form.stake || isNaN(parseFloat(form.stake)) || parseFloat(form.stake) <= 0) return setStatus({ msg: 'Add the amount you bet.', type: 'err' })
    if (form.betStatus !== 'pending' && (!form.payout || isNaN(parseFloat(form.payout)))) return setStatus({ msg: `Add the amount ${form.betStatus === 'lost' ? 'lost' : 'won'}.`, type: 'err' })
    if (!form.description) return setStatus({ msg: 'Add a short bet description.', type: 'err' })

    setSubmitting(true)
    setStatus({ msg: 'Submitting…', type: 'info' })

    try {
      let image_url = null
      if (imageBase64) {
        try {
          const upRes = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imageBase64, mediaType, fileName: 'slip' }),
          })
          const upData = await readJson(upRes)
          image_url = upData.url || null
        } catch {
          image_url = null // the slip still goes on the board without the image link
        }
      }

      const name = form.name.trim().replace(/^@+/, '')
      const payload = {
        name,
        odds: form.odds,
        stake: parseFloat(form.stake),
        payout: form.betStatus === 'pending' ? 0 : parseFloat(form.payout),
        potential_payout: parseFloat(form.payout) || 0,
        description: form.description,
        bet_status: form.betStatus,
        image_url,
        legs: form.legs?.length ? form.legs : null,
        board_date: form.boardDate || undefined,
        scan_token: form.scanToken,
      }

      const r = await fetch('/api/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await readJson(r)
      if (!r.ok) {
        if (SUBMIT_ERRORS[data.code]) {
          setStatus({ msg: SUBMIT_ERRORS[data.code], type: 'err' })
          setSubmitting(false)
          return
        }
        throw new Error(data.error || 'Save failed')
      }

      try { localStorage.setItem('ds_handle', name) } catch {}
      if (view !== 'day') fetchPeriod(view, selectedDate)
      const entry = data.entry
      const onThisBoard = entry?.date === selectedDate || (!entry?.date && isToday)
      const others = entries.filter(e => e.id !== data.replaced_id && e.id !== entry?.id)
      if (onThisBoard) setEntries([...others, entry])
      else if (data.replaced_id) setEntries(others)

      // Ready-made X post for the player to share their slip
      const boardWord = entry?.date && entry.date !== today ? "yesterday's" : "today's"
      if (form.betStatus === 'won') {
        const rank = onThisBoard
          ? [...others.filter(e => e.bet_status === 'won' && (!e.date || e.date === entry.date)), entry]
              .sort((a, b) => b.payout - a.payout).findIndex(e => e.id === entry.id) + 1
          : 0
        setShareText(
          `Just cashed ${form.odds} for ${formatMoney(entry?.payout ?? form.payout)} 💰\n` +
          (rank ? `#${rank} on ${boardWord} DailySlips board 🏆` : `Up on ${boardWord} DailySlips board 🏆`) +
          `\n\nThink you can top it? 👇\ndailyslips.app/u/${name} #DailySlips`
        )
      } else if (form.betStatus === 'pending') {
        setShareText(`Locked in: ${form.description} (${form.odds}) 🎟️\nTracking it on the DailySlips board — sweat it with me 👇\ndailyslips.app/u/${name} #DailySlips`)
      } else {
        setShareText('')
      }
      setSettledNote(!!data.settled)
      setForm(f => ({ ...f, boardDate: entry?.date || f.boardDate }))
      setTab(form.betStatus === 'pending' ? 'pending' : 'dollars')
      setScanStep('done')
      setStatus({ msg: '', type: '' })
    } catch (err) {
      setStatus({
        msg: err.code === 'network' || err instanceof TypeError
          ? "Your slip wasn't saved — check your connection and tap Add again."
          : "Your slip wasn't saved — tap Add again. If it keeps failing, try again in a few minutes.",
        type: 'err',
      })
    }
    setSubmitting(false)
  }

  async function handleUpdateStatus(entry, newStatus) {
    try {
      const body = { bet_status: newStatus }
      if (newStatus === 'won' && (!entry.payout || entry.payout === 0) && entry.potential_payout) {
        body.payout = entry.potential_payout
      }
      const r = await fetch(`/api/entries/${entry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': adminKey },
        body: JSON.stringify(body),
      })
      if (!r.ok) throw new Error('Update failed')
      const data = await r.json()
      setEntries(prev => prev.map(e => e.id === entry.id ? { ...e, bet_status: newStatus, payout: data.entry?.payout ?? e.payout } : e))
      setExpandedEntry(null)
    } catch (err) {
      alert('Could not update: ' + err.message)
    }
  }

  function resetForm() {
    setShowForm(false)
    setImagePreview(null)
    setImageBase64(null)
    setScanStep('idle')
    setScanError(null)
    setForm(EMPTY_FORM)
    setStatus({ msg: '', type: '' })
    setShareText('')
    setSettledNote(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  // ── Admin ────────────────────────────────────────────────

  async function verifyAdmin(pin, quiet = false) {
    try {
      const r = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      })
      const data = await readJson(r)
      if (!r.ok) throw new Error(data.error || 'Incorrect PIN')
      setIsAdmin(true)
      setAdminKey(pin)
      setShowAdminLogin(false)
      setAdminError('')
      try { sessionStorage.setItem('ds_admin', pin) } catch {}
    } catch (err) {
      try { sessionStorage.removeItem('ds_admin') } catch {}
      if (!quiet) setAdminError(err.message || 'Incorrect PIN')
    }
  }

  function checkAdmin() {
    if (!adminPin) return
    verifyAdmin(adminPin)
    setAdminPin('')
  }

  function signOutAdmin() {
    setIsAdmin(false)
    setAdminKey('')
    setAdminPin('')
    try { sessionStorage.removeItem('ds_admin') } catch {}
  }

  const thisWeek = weekStart(today)
  const shownWeek = weekStart(selectedDate)
  const thisMonth = monthStart(today)
  const shownMonth = monthStart(selectedDate)
  const allDayEntries = entries.filter(e => !e.date || e.date === selectedDate)
  const xPost = view === 'day'
    ? buildBoardPost(allDayEntries, selectedDate)
    : buildLeadersPost(periodData?.entries || [], view, selectedDate)
  const xLoading = view === 'day' ? loading : periodLoading || !periodData
  const xLabel = view === 'day' ? `𝕏 post · ${shortDate(selectedDate)}`
    : view === 'week' ? `𝕏 weekly post · ${weekLabel(shownWeek)}`
    : view === 'month' ? `𝕏 monthly post · ${monthLabel(selectedDate)}`
    : '𝕏 all-time post'

  const isCurrentPeriod = view === 'week' ? shownWeek === thisWeek : view === 'month' ? shownMonth === thisMonth : view === 'all' ? true : isToday
  const navKicker = view === 'week'
    ? shownWeek === thisWeek ? 'This week' : shownWeek === addDays(thisWeek, -7) ? 'Last week' : 'Past week'
    : view === 'month'
      ? shownMonth === thisMonth ? 'This month' : shownMonth === addMonths(thisMonth, -1) ? 'Last month' : 'Past month'
      : isToday ? 'Today' : selectedDate === addDays(today, -1) ? 'Yesterday' : 'Past board'
  const navLabel = view === 'week' ? weekLabel(shownWeek) : view === 'month' ? monthLabel(selectedDate) : longDate(selectedDate)
  const unit = view === 'week' ? 'week' : view === 'month' ? 'month' : 'day'

  async function copyXPost() {
    try {
      await navigator.clipboard.writeText(xPost)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  async function handleInstall() {
    if (installPrompt) {
      installPrompt.prompt()
      const { outcome } = await installPrompt.userChoice
      if (outcome === 'accepted') setShowInstallBanner(false)
    }
  }

  function dismissInstall() {
    setShowInstallBanner(false)
    try { localStorage.setItem('ds_install_dismissed', '1') } catch {}
  }

  // ── Render ───────────────────────────────────────────────

  const sorted = sortedEntries()
  const topWin = won.reduce((m, e) => Math.max(m, Number(e.payout) || 0), 0)
  const topOdds = won.reduce((best, e) => (!best || oddsToDecimal(e.odds) > oddsToDecimal(best.odds) ? e : best), null)
  const help = scanError ? UPLOAD_HELP[scanError.code] || UPLOAD_HELP.unknown : null

  return (
    <>
      <SiteMeta />

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brand}>
            <h1 className={styles.logo}>DailySlips</h1>
            <span className={styles.tagline}>Daily bet leaderboard</span>
          </div>
          <button className={styles.submitBtn} onClick={openUpload}>+ Submit slip</button>
        </div>
      </header>

      <main className={styles.container}>
        {showInstallBanner && (
          <div className={styles.installBanner}>
            <div className={styles.installText}>
              <span className={styles.installTitle}>Add DailySlips to your home screen</span>
              <span className={styles.installSub}>
                {isIOS ? 'Tap Share, then "Add to Home Screen"' : 'Open it like an app, one tap away'}
              </span>
            </div>
            {!isIOS && installPrompt && <button className={styles.installBtn} onClick={handleInstall}>Install</button>}
            <button className={styles.iconBtn} onClick={dismissInstall} aria-label="Dismiss">✕</button>
          </div>
        )}

        {/* Day / week / month / all-time switch */}
        <div className={styles.viewSwitch} role="tablist" aria-label="Leaderboard view">
          {[['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['all', 'All-time']].map(([v, label]) => (
            <button key={v} role="tab" aria-selected={view === v}
              className={`${styles.viewBtn} ${view === v ? styles.viewBtnActive : ''}`}
              onClick={() => switchView(v)}>{label}</button>
          ))}
        </div>

        {/* Date navigation */}
        {view !== 'all' && (
          <div className={styles.dateNav}>
            <button className={styles.dateArrow} onClick={() => step(-1)} aria-label={`Previous ${unit}`}>‹</button>
            <div className={styles.dateCenter}>
              <span className={styles.dateKicker}>{navKicker}</span>
              <span className={styles.dateLabel}>{navLabel} <span className={styles.caret}>▾</span></span>
              <input
                type="date"
                className={styles.dateOverlay}
                value={selectedDate}
                max={today}
                onClick={e => { try { e.currentTarget.showPicker && e.currentTarget.showPicker() } catch {} }}
                onChange={e => goToDate(e.target.value)}
                aria-label="Pick a date"
              />
            </div>
            <button className={styles.dateArrow} onClick={() => step(1)} disabled={isCurrentPeriod} aria-label={`Next ${unit}`}>›</button>
          </div>
        )}
        {view !== 'all' && !isCurrentPeriod && (
          <button className={styles.backToday} onClick={() => goToDate(today)}>{view === 'day' ? 'Back to today' : `Back to this ${unit}`}</button>
        )}

        {/* Sport filter */}
        {sportsHere.length > 0 && (
          <div className={styles.sportChips} role="tablist" aria-label="Filter by sport">
            <button className={`${styles.chip} ${!sport ? styles.chipActive : ''}`} onClick={() => { setSport(''); setExpandedEntry(null) }}>All sports</button>
            {sportsHere.map(s => (
              <button key={s.id} className={`${styles.chip} ${sport === s.id ? styles.chipActive : ''}`}
                onClick={() => { setSport(sport === s.id ? '' : s.id); setExpandedEntry(null) }}>
                {s.emoji} {s.id}
              </button>
            ))}
          </div>
        )}

        {view !== 'day' && (
          <LeadersBoard period={view} data={periodData} loading={periodLoading} error={periodError}
            isCurrent={isCurrentPeriod} sport={sport}
            expanded={expandedEntry} setExpanded={setExpandedEntry}
            onRetry={() => reload()} onSubmit={openUpload} />
        )}

        {view === 'day' && (<>
        {/* Day summary */}
        <div className={styles.stats}>
          <div className={styles.stat}>
            <span className={styles.statValue}>{loading ? '–' : dayEntries.length}</span>
            <span className={styles.statLabel}>Slips</span>
          </div>
          <div className={styles.stat}>
            <span className={`${styles.statValue} ${topWin ? styles.green : ''}`}>{loading || !topWin ? '–' : formatMoney(topWin)}</span>
            <span className={styles.statLabel}>Biggest win</span>
          </div>
          <div className={styles.stat}>
            <span className={`${styles.statValue} ${topOdds ? styles.accent : ''}`}>{loading || !topOdds ? '–' : topOdds.odds}</span>
            <span className={styles.statLabel}>Longest odds</span>
          </div>
        </div>

        {/* Tabs */}
        <div className={styles.tabs} role="tablist">
          {TABS.map(t => {
            const count = t.id === 'pending' ? pending.length : won.length
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={`${styles.tab} ${tab === t.id ? styles.tabActive : ''}`}
                onClick={() => { setTab(t.id); setExpandedEntry(null) }}
              >
                {t.label}
                {t.id === 'pending' && count > 0 && <span className={styles.tabCount}>{count}</span>}
              </button>
            )
          })}
        </div>

        {/* Board */}
        <section className={styles.board}>
          {loading ? (
            <>
              <div className={styles.skeleton} />
              <div className={styles.skeleton} />
              <div className={styles.skeleton} />
            </>
          ) : loadError ? (
            <div className={styles.empty}>
              <span className={styles.emptyTitle}>Couldn&apos;t load the board</span>
              <span className={styles.emptySub}>Check your connection and try again.</span>
              <button className={styles.secondaryBtn} onClick={() => fetchEntries(selectedDate)}>Retry</button>
            </div>
          ) : sorted.length === 0 ? (
            <div className={styles.empty}>
              {tab === 'pending' ? (
                <>
                  <span className={styles.emptyTitle}>No pending slips</span>
                  <span className={styles.emptySub}>Bets still in play will show up here.</span>
                </>
              ) : isToday ? (
                <>
                  <span className={styles.emptyTitle}>{entries.length ? 'No winners yet today' : 'No slips yet today'}</span>
                  <span className={styles.emptySub}>Cash a ticket, upload the screenshot, and take the #1 spot.</span>
                  <ol className={styles.howItWorks}>
                    <li><b>1</b> Screenshot your settled bet</li>
                    <li><b>2</b> Upload it — AI reads the slip</li>
                    <li><b>3</b> Add your X handle and climb the board</li>
                  </ol>
                  <button className={styles.primaryBtn} onClick={openUpload}>Submit a slip</button>
                </>
              ) : (
                <>
                  <span className={styles.emptyTitle}>No winning slips on {shortDate(selectedDate)}</span>
                  <span className={styles.emptySub}>Try another day with the arrows above.</span>
                </>
              )}
            </div>
          ) : (
            sorted.slice(0, 10).map((entry, i) => {
              const isPending = entry.bet_status === 'pending'
              const isExpanded = expandedEntry === entry.id
              const rankCls = isPending ? '' : [styles.rank1, styles.rank2, styles.rank3][i] || ''
              return (
                <article key={entry.id} className={`${styles.entry} ${rankCls} ${isPending ? styles.entryPending : ''} ${isExpanded ? styles.entryOpen : ''}`}>
                  <button className={styles.entryRow} onClick={() => setExpandedEntry(isExpanded ? null : entry.id)} aria-expanded={isExpanded}>
                    <span className={styles.rank}>{isPending ? '⏳' : i + 1}</span>
                    <span className={styles.entryInfo}>
                      <span className={styles.entryName}>
                        {formatName(entry.name)}
                        {isAdmin && entry.manual_fields && <span className={styles.typedBadge} title={`Typed in: ${entry.manual_fields}`}>typed</span>}
                      </span>
                      <span className={styles.entryDesc}>{entry.sport ? sportEmoji(entry.sport) + ' ' : ''}{entry.description}</span>
                    </span>
                    <span className={styles.entryMeta}>
                      {isPending ? (
                        <>
                          <span className={styles.mainVal}>{entry.odds}</span>
                          <span className={styles.subVal}>
                            {entry.potential_payout ? `to win ${formatMoney(entry.potential_payout)}` : `${formatMoney(entry.stake)} bet`}
                          </span>
                        </>
                      ) : tab === 'dollars' ? (
                        <>
                          <span className={`${styles.mainVal} ${styles.green}`}>{formatMoney(entry.payout)}</span>
                          <span className={styles.subVal}>{entry.odds}</span>
                        </>
                      ) : (
                        <>
                          <span className={`${styles.mainVal} ${styles.accent}`}>{entry.odds}</span>
                          <span className={styles.subVal}>won {formatMoney(entry.payout)}</span>
                        </>
                      )}
                    </span>
                    <span className={styles.chevron} aria-hidden="true">›</span>
                  </button>

                  {isExpanded && (
                    <div className={styles.entryDetail}>
                      <div className={styles.detailStats}>
                        <span><em>Odds</em>{entry.odds}</span>
                        <span><em>Bet</em>{formatMoney(entry.stake)}</span>
                        <span>
                          <em>{isPending ? 'To win' : entry.bet_status === 'lost' ? 'Lost' : 'Won'}</em>
                          {formatMoney(isPending ? entry.potential_payout : entry.payout)}
                        </span>
                      </div>

                      {entry.legs && entry.legs.length > 0 && (
                        <>
                          <div className={styles.legsTitle}>
                            {entry.legs.length === 1 ? 'Bet details' : `Parlay · ${entry.legs.length} legs`}
                          </div>
                          {entry.legs.map((leg, li) => {
                            const legSc = leg.status ? STATUS_CONFIG[leg.status] || STATUS_CONFIG.pending : null
                            return (
                              <div key={li} className={styles.legRow}>
                                <div className={styles.legInfo}>
                                  <span className={styles.legSelection}>{leg.selection}</span>
                                  <span className={styles.legMarket}>{leg.market}</span>
                                </div>
                                <div className={styles.legMeta}>
                                  {leg.odds && <span className={styles.legOdds}>{leg.odds}</span>}
                                  {legSc && <span className={`${styles.legStatus} ${styles[legSc.cls]}`}>{legSc.label}</span>}
                                </div>
                              </div>
                            )
                          })}
                        </>
                      )}

                      <div className={styles.detailActions}>
                        <div className={styles.detailLinks}>
                          <Link href={playerPath(entry.name)} className={styles.linkBtn}>{formatName(entry.name)}&apos;s page →</Link>
                          {entry.image_url && (
                            <a href={entry.image_url} target="_blank" rel="noopener noreferrer" className={styles.linkBtn}>
                              View slip ↗
                            </a>
                          )}
                        </div>
                        {isPending && isAdmin && (
                          <div className={styles.settleRow}>
                            <span>Settle:</span>
                            <button className={styles.wonBtn} onClick={() => handleUpdateStatus(entry, 'won')}>Won</button>
                            <button className={styles.lostBtn} onClick={() => handleUpdateStatus(entry, 'lost')}>Lost</button>
                          </div>
                        )}
                        {isPending && !isAdmin && (
                          <button className={styles.settleUpload} onClick={openUpload}>Settled? Upload the final slip</button>
                        )}
                      </div>
                      {isAdmin && entry.manual_fields && (
                        <div className={styles.typedNote}>
                          Typed in by the player (AI couldn&apos;t read it): {entry.manual_fields.replace(/,/g, ', ')}. Check the slip.
                        </div>
                      )}
                      {isAdmin && (
                        <div className={styles.adminEdit}>
                          {editing?.id === entry.id ? (
                            <>
                              <div className={styles.adminEditGrid}>
                                <label>Board date
                                  <input type="date" value={editing.date} max={today} onChange={e => setEditing(f => ({ ...f, date: e.target.value }))} />
                                </label>
                                <label>Status
                                  <select value={editing.bet_status} onChange={e => setEditing(f => ({ ...f, bet_status: e.target.value }))}>
                                    <option value="won">Won</option>
                                    <option value="lost">Lost</option>
                                    <option value="pending">Pending</option>
                                  </select>
                                </label>
                                <label>Payout ($)
                                  <input type="number" inputMode="decimal" step="0.01" min="0" value={editing.payout}
                                    disabled={editing.bet_status === 'pending'}
                                    onChange={e => setEditing(f => ({ ...f, payout: e.target.value }))} />
                                </label>
                                <label>Sport
                                  <select value={editing.sport} onChange={e => setEditing(f => ({ ...f, sport: e.target.value }))}>
                                    <option value="">—</option>
                                    {SPORTS.map(s => <option key={s.id} value={s.id}>{s.emoji} {s.id}</option>)}
                                  </select>
                                </label>
                              </div>
                              <div className={styles.adminEditActions}>
                                <button className={styles.adminSave} onClick={saveEdit}>Save</button>
                                <button className={styles.adminCancel} onClick={() => setEditing(null)}>Cancel</button>
                                <button className={`${styles.adminDelete} ${confirmDelete ? styles.adminDeleteArmed : ''}`} onClick={deleteEntry}>
                                  {confirmDelete ? 'Tap again to delete' : 'Delete'}
                                </button>
                              </div>
                              {editError && <span className={styles.adminError}>{editError}</span>}
                            </>
                          ) : (
                            <button className={styles.adminEditBtn} onClick={() => startEdit(entry)}>✎ Edit slip</button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              )
            })
          )}
        </section>
        </>)}

        {/* Admin-only X post */}
        {isAdmin && (
          <section className={styles.xpost}>
            <div className={styles.xpostHead}>
              <span className={styles.xpostLabel}>{xLabel}</span>
              <span className={styles.adminBadge}>Admin</span>
            </div>
            <pre className={styles.xpostText}>{xLoading ? 'Loading…' : xPost}</pre>
            <div className={styles.xpostActions}>
              <button className={styles.copyBtn} onClick={copyXPost} disabled={xLoading}>
                {copied ? 'Copied ✓' : 'Copy post'}
              </button>
              <a className={styles.postBtn} href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(xPost)}`} target="_blank" rel="noopener noreferrer">
                Open in 𝕏
              </a>
            </div>
          </section>
        )}

        <footer className={styles.footer}>
          <span>Slips that settle today can be submitted until 10am CT tomorrow.</span>
          {isAdmin ? (
            <button className={styles.footerLink} onClick={signOutAdmin}>Sign out of admin</button>
          ) : showAdminLogin ? (
            <div className={styles.adminRow}>
              <input
                className={styles.adminInput}
                type="password"
                inputMode="numeric"
                placeholder="PIN"
                autoFocus
                value={adminPin}
                onChange={e => setAdminPin(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && checkAdmin()}
              />
              <button className={styles.adminBtn} onClick={checkAdmin}>Enter</button>
              <button className={styles.footerLink} onClick={() => { setShowAdminLogin(false); setAdminError('') }}>Cancel</button>
            </div>
          ) : (
            <button className={styles.footerLink} onClick={() => setShowAdminLogin(true)}>Admin</button>
          )}
          {adminError && <span className={styles.adminError}>{adminError}</span>}
        </footer>
      </main>

      {/* Thumb-reachable submit button on phones */}
      {!showForm && (
        <div className={styles.bottomBar}>
          <button className={styles.bottomCta} onClick={openUpload}>📸 Submit your slip</button>
        </div>
      )}

      <input type="file" accept="image/*,.heic,.heif" ref={fileRef} style={{ display: 'none' }} onChange={handleFile} />

      {showForm && (
        <div className={styles.overlay} onClick={(e) => e.target === e.currentTarget && !submitting && resetForm()}>
          <div className={styles.modal} role="dialog" aria-modal="true">
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>
                {scanStep === 'confirm' ? 'Check your slip' : scanStep === 'done' ? 'Submitted' : 'Submit your slip'}
              </h2>
              <button className={styles.iconBtn} onClick={resetForm} aria-label="Close">✕</button>
            </div>

            {scanStep === 'idle' && (
              <>
                <button className={styles.dropzone} onClick={() => fileRef.current?.click()}>
                  <span className={styles.dropIcon}>📸</span>
                  <span className={styles.dropTitle}>Upload a screenshot of your bet slip</span>
                  <span className={styles.dropSub}>JPG, PNG or HEIC · phone or desktop</span>
                </button>
                <div className={styles.tipBox}>
                  <span className={styles.tipTitle}>For a quick read</span>
                  <ul>
                    <li>Screenshot from <b>My Bets → Settled</b> so the result and date show</li>
                    <li>Make sure the <b>odds, wager and payout</b> are visible</li>
                    <li>Only bets that <b>settled today</b> count (yesterday&apos;s until 10am CT)</li>
                    <li>Bet already on the board as <b>pending</b>? Upload the settled slip with the same handle and it updates</li>
                  </ul>
                </div>
              </>
            )}

            {scanStep === 'scanning' && (
              <div className={styles.scanning}>
                {imagePreview && <img src={imagePreview} alt="Your bet slip" className={styles.preview} />}
                <div className={styles.scanLabel}><span className={styles.spinner} /> Reading your slip…</div>
              </div>
            )}

            {scanStep === 'error' && help && (
              <div className={styles.errorState}>
                {imagePreview && <img src={imagePreview} alt="Your bet slip" className={`${styles.preview} ${styles.previewSmall}`} />}
                <div className={styles.helpCard}>
                  <span className={styles.helpTitle}>{help.title}</span>
                  {scanError.message && (scanError.code === 'old_slip' || scanError.code === 'window_closed') && (
                    <span className={styles.helpDetail}>{scanError.message}</span>
                  )}
                  <span className={styles.helpLead}>What to try:</span>
                  <ul className={styles.helpTips}>
                    {help.tips.map((t, i) => <li key={i}>{t}</li>)}
                  </ul>
                </div>
                <div className={styles.formActions}>
                  <button className={styles.primaryBtn} onClick={pickAnother}>Try another screenshot</button>
                  <button className={styles.secondaryBtn} onClick={resetForm}>Close</button>
                </div>
              </div>
            )}

            {scanStep === 'confirm' && (
              <form onSubmit={handleSubmit} className={styles.form}>
                {imagePreview && <img src={imagePreview} alt="Your bet slip" className={`${styles.preview} ${styles.previewSmall}`} />}
                <p className={styles.confirmNote}>
                  We read your slip — add your X handle and submit.
                  {Object.values(form.locked || {}).some(Boolean) && <> The <span className={styles.lockIcon}>🔒</span> numbers come straight from the slip.</>}
                </p>
                {form.boardDate && form.boardDate !== today && (
                  <p className={styles.boardNote}>This bet settled yesterday, so it goes on <b>{longDate(form.boardDate)}</b>&apos;s board.</p>
                )}

                <div className={styles.statusSelector}>
                  {['won', 'pending', 'lost'].map(s => (
                    <button key={s} type="button"
                      className={`${styles.statusOption} ${form.betStatus === s ? styles.statusOptionActive : ''} ${styles['statusOption_' + s]}`}
                      disabled={form.locked?.bet_status && form.betStatus !== s}
                      onClick={() => setForm(f => ({ ...f, betStatus: s }))}>
                      {STATUS_CONFIG[s].label}
                    </button>
                  ))}
                </div>

                <div className={styles.formGrid}>
                  <div className={`${styles.formField} ${styles.fullWidth}`}>
                    <label htmlFor="f-name">Your X handle</label>
                    <div className={styles.handleInput}>
                      <span>@</span>
                      <input id="f-name" type="text" placeholder="yourhandle" maxLength={30} autoCapitalize="none" autoCorrect="off"
                        value={form.name.replace(/^@+/, '')}
                        onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                    </div>
                  </div>
                  <div className={styles.formField}>
                    <label htmlFor="f-odds">Odds{form.locked?.odds && ' 🔒'}</label>
                    <input id="f-odds" type="text" placeholder="+450" value={form.odds} readOnly={!!form.locked?.odds}
                      onChange={e => setForm(f => ({ ...f, odds: e.target.value }))} />
                  </div>
                  <div className={styles.formField}>
                    <label htmlFor="f-stake">Amount bet ($){form.locked?.stake && ' 🔒'}</label>
                    <input id="f-stake" type="number" inputMode="decimal" placeholder="50.00" min="0.01" step="0.01" value={form.stake} readOnly={!!form.locked?.stake}
                      onChange={e => setForm(f => ({ ...f, stake: e.target.value }))} />
                  </div>
                  <div className={`${styles.formField} ${styles.fullWidth}`}>
                    <label htmlFor="f-payout">{form.betStatus === 'pending' ? 'To win ($)' : form.betStatus === 'lost' ? 'Amount lost ($)' : 'Amount won ($)'}{form.locked?.payout && ' 🔒'}</label>
                    <input id="f-payout" type="number" inputMode="decimal" placeholder="275.00" min="0" step="0.01" value={form.payout} readOnly={!!form.locked?.payout}
                      onChange={e => setForm(f => ({ ...f, payout: e.target.value }))} />
                  </div>
                  <div className={`${styles.formField} ${styles.fullWidth}`}>
                    <label htmlFor="f-desc">Bet description</label>
                    <input id="f-desc" type="text" placeholder="Chiefs ML + Over 52.5 parlay" maxLength={80}
                      value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
                  </div>
                </div>

                {form.legs?.length > 1 && (
                  <p className={styles.legsNote}>Parlay · {form.legs.length} legs detected — they&apos;ll show when someone taps your slip.</p>
                )}

                {status.msg && (
                  <p className={`${styles.status} ${styles['status_' + status.type]}`}>{status.msg}</p>
                )}

                <div className={styles.formActions}>
                  <button type="submit" className={styles.primaryBtn} disabled={submitting}>
                    {submitting ? 'Submitting…' : 'Add to leaderboard'}
                  </button>
                  <button type="button" className={styles.secondaryBtn} onClick={resetForm} disabled={submitting}>Cancel</button>
                </div>
              </form>
            )}

            {scanStep === 'done' && (
              <div className={styles.doneState}>
                <span className={styles.doneIcon}>🎉</span>
                <span className={styles.doneTitle}>
                  {settledNote
                    ? `Your pending bet is now ${form.betStatus === 'won' ? 'a winner' : 'settled'}`
                    : form.boardDate && form.boardDate !== today ? `Added to ${longDate(form.boardDate)}\u2019s board` : 'Your slip is on the board'}
                </span>
                <span className={styles.doneSub}>
                  {form.betStatus === 'pending'
                    ? 'When it settles, upload the final slip and your entry updates automatically.'
                    : form.betStatus === 'won'
                      ? 'The top slips get posted on X every morning with your handle tagged.'
                      : 'Thanks for keeping it honest. On to the next one.'}
                </span>
                {shareText && (
                  <a className={styles.shareBtn} href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer">
                    Share on 𝕏
                  </a>
                )}
                <button className={shareText ? styles.secondaryBtn : styles.primaryBtn} onClick={resetForm}>See the board</button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

// ── Week / month / all-time leaderboard ──────────────────
const PERIOD_WORDS = { week: 'this week', month: 'this month', all: 'all-time' }

function LeadersBoard({ period, data, loading, error, isCurrent, sport, expanded, setExpanded, onRetry, onSubmit }) {
  const entries = (data?.entries || []).filter(e => !sport || e.sport === sport)
  const w = aggregateWeek(entries)
  const leaders = w.leaders
  const busy = loading || !data
  const word = period === 'all' ? 'all-time' : isCurrent ? PERIOD_WORDS[period] : `that ${period}`
  const biggestHits = period === 'all'
    ? entries.filter(e => e.bet_status === 'won').sort((a, b) => b.payout - a.payout).slice(0, 5)
    : []

  return (
    <>
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statValue}>{busy ? '–' : period === 'all' ? w.wins : w.slips}</span>
          <span className={styles.statLabel}>{period === 'all' ? 'Winning slips' : 'Slips'}</span>
        </div>
        <div className={styles.stat}>
          <span className={`${styles.statValue} ${w.cashed ? styles.green : ''}`}>{busy || !w.cashed ? '–' : formatMoney(w.cashed)}</span>
          <span className={styles.statLabel}>Total cashed</span>
        </div>
        <div className={styles.stat}>
          <span className={`${styles.statValue} ${w.longest ? styles.accent : ''}`}>{busy || !w.longest ? '–' : w.longest.odds}</span>
          <span className={styles.statLabel}>Longest hit</span>
        </div>
      </div>

      <div className={styles.sectionLabel}>Top earners · total won {period === 'all' ? 'all-time' : `for the ${period}`}{sport ? ` · ${sport}` : ''}</div>

      <section className={styles.board}>
        {busy && !error ? (
          <>
            <div className={styles.skeleton} />
            <div className={styles.skeleton} />
            <div className={styles.skeleton} />
          </>
        ) : error ? (
          <div className={styles.empty}>
            <span className={styles.emptyTitle}>Couldn&apos;t load the board</span>
            <span className={styles.emptySub}>Check your connection and try again.</span>
            <button className={styles.secondaryBtn} onClick={onRetry}>Retry</button>
          </div>
        ) : leaders.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyTitle}>No winning {sport ? sport + ' ' : ''}slips {word}</span>
            <span className={styles.emptySub}>
              {isCurrent ? 'Every winning slip adds to your total. Get on the board.' : 'Try another one with the arrows above.'}
            </span>
            {isCurrent && <button className={styles.primaryBtn} onClick={onSubmit}>Submit a slip</button>}
          </div>
        ) : (
          leaders.slice(0, period === 'all' ? 25 : 10).map((p, i) => {
            const key = 'p-' + p.name.toLowerCase()
            const isOpen = expanded === key
            const rankCls = [styles.rank1, styles.rank2, styles.rank3][i] || ''
            return (
              <article key={key} className={`${styles.entry} ${rankCls} ${isOpen ? styles.entryOpen : ''}`}>
                <button className={styles.entryRow} onClick={() => setExpanded(isOpen ? null : key)} aria-expanded={isOpen}>
                  <span className={styles.rank}>{i + 1}</span>
                  <span className={styles.entryInfo}>
                    <span className={styles.entryName}>{formatName(p.name)}</span>
                    <span className={styles.entryDesc}>
                      {p.wins} {p.wins === 1 ? 'win' : 'wins'}{p.best ? ` · best hit ${p.best.odds}` : ''}
                    </span>
                  </span>
                  <span className={styles.entryMeta}>
                    <span className={`${styles.mainVal} ${styles.green}`}>{formatMoney(p.total)}</span>
                    <span className={styles.subVal}>total won</span>
                  </span>
                  <span className={styles.chevron} aria-hidden="true">›</span>
                </button>
                {isOpen && (
                  <div className={styles.entryDetail}>
                    <div className={styles.legsTitle}>Winning slips</div>
                    {p.slips.slice(0, 10).map(e => (
                      <div key={e.id} className={styles.legRow}>
                        <div className={styles.legInfo}>
                          <span className={styles.legSelection}>{e.sport ? sportEmoji(e.sport) + ' ' : ''}{e.description}</span>
                          <span className={styles.legMarket}>{e.date ? longDate(e.date) : ''} · {e.odds}</span>
                        </div>
                        <div className={styles.legMeta}>
                          <span className={styles.weekPayout}>{formatMoney(e.payout)}</span>
                          {e.image_url && (
                            <a href={e.image_url} target="_blank" rel="noopener noreferrer" className={styles.linkBtn}>Slip ↗</a>
                          )}
                        </div>
                      </div>
                    ))}
                    <div className={styles.detailActions}>
                      <Link href={playerPath(p.name)} className={styles.linkBtn}>{formatName(p.name)}&apos;s page →</Link>
                    </div>
                  </div>
                )}
              </article>
            )
          })
        )}
      </section>

      {biggestHits.length > 0 && !busy && (
        <>
          <div className={styles.sectionLabel} style={{ marginTop: 24 }}>Biggest hits ever{sport ? ` · ${sport}` : ''}</div>
          <section className={styles.board}>
            {biggestHits.map((e, i) => (
              <Link key={e.id} href={playerPath(e.name)} className={styles.slipRow}>
                <div className={styles.legInfo}>
                  <span className={styles.legSelection}>{i + 1}. {formatName(e.name)}</span>
                  <span className={styles.legMarket}>{e.sport ? sportEmoji(e.sport) + ' ' : ''}{e.description} · {e.odds}</span>
                </div>
                <div className={styles.legMeta}>
                  <span className={styles.weekPayout}>{formatMoney(e.payout)}</span>
                </div>
              </Link>
            ))}
          </section>
        </>
      )}
    </>
  )
}
