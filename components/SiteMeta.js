import Head from 'next/head'

const DEFAULT_TITLE = 'DailySlips — Daily Bet Leaderboard'
const DEFAULT_DESC = 'Cash a ticket, post the slip, top the board. AI reads your bet slip screenshot in seconds.'

// Page title + link-preview tags (X, iMessage, Discord…). Each page sets its own.
export default function SiteMeta({ title = DEFAULT_TITLE, description = DEFAULT_DESC, path = '' }) {
  const url = 'https://dailyslips.app' + path
  return (
    <Head>
      <title>{title}</title>
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta property="og:type" content="website" key="og:type" />
      <meta property="og:site_name" content="DailySlips" key="og:site_name" />
      <meta property="og:url" content={url} key="og:url" />
      <meta property="og:title" content={title} key="og:title" />
      <meta property="og:description" content={description} key="og:description" />
      <meta property="og:image" content="https://dailyslips.app/og.png" key="og:image" />
      <meta property="og:image:width" content="1200" key="og:image:width" />
      <meta property="og:image:height" content="630" key="og:image:height" />
      <meta name="twitter:card" content="summary_large_image" key="twitter:card" />
      <meta name="twitter:title" content={title} key="twitter:title" />
      <meta name="twitter:description" content={description} key="twitter:description" />
      <meta name="twitter:image" content="https://dailyslips.app/og.png" key="twitter:image" />
    </Head>
  )
}
