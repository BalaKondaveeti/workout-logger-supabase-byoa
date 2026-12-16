import { useDayPreview } from '../components/DayPreview'
import { useEffect } from 'react'
import { PageHeader } from '../components/Bits'
import { Feed } from '../components/Feed'
import { Heatmap } from '../components/Heatmap'
import { CheckIcon } from '../components/Icons'
import { Freshness } from '../components/SaveStatus'
import { daySplitIds } from '../lib/types'
import { pruneEmptyLogs } from '../lib/actions'
import { useIndex } from '../lib/derive'
import { usePrefs } from '../lib/prefs'
import { restLevel } from '../lib/stats'
import { addDays, daysBetween, shortDate, today } from '../lib/dates'

export function Home() {
  const ix = useIndex()
  const preview = useDayPreview()
  const now = today()
  useEffect(() => {
    pruneEmptyLogs() // exercises added but never given a set aren't kept
  }, [])
  const visits = ix.dates.filter((d) => d <= now)
  const last = visits[0]
  const since = last ? daysBetween(last, now) : null
  const level = restLevel(since)
  const visits7 = visits.filter((d) => d >= addDays(now, -6)).length
  const visits30 = visits.filter((d) => d >= addDays(now, -29)).length

  return (
    <div className="page">
      <PageHeader title={<h1 className="large-title">Gym</h1>} right={<Freshness />} />
      <section className="visit-hero" data-level={level} aria-label="Last visit">
        {since === 0 ? (
          <span className="hero-num hero-check">
            <CheckIcon size={28} />
          </span>
        ) : (
          <span className="hero-num">{since ?? '–'}</span>
        )}
        <span className="hero-text">
          <strong>
            {since === null
              ? 'No workouts yet'
              : since === 0
                ? 'Worked out today'
                : `day${since === 1 ? '' : 's'} since your last workout`}
          </strong>
          <span>
            {since ? `Last on ${shortDate(last!)}. ` : ''}
            {visits7} {visits7 === 1 ? 'visit' : 'visits'} in 7 days, {visits30} in 30
          </span>
        </span>
      </section>
      <SplitGaps />
      <section className="section">
        <h2>Activity</h2>
        <div className="card card-pad">
          <Heatmap values={ix.setsPerDate} onTap={preview.open} />
        </div>
      </section>
      {preview.sheet}
      <section className="section">
        <h2>Gym sessions</h2>
        <Feed />
      </section>
    </div>
  )
}

// A split's day count turns red after this many days without it.
const SPLIT_LATE_DAYS = 4

// Days since each split was last done, and its usual gap. Longest-ago first, so the top one is
// what's due next.
function SplitGaps() {
  const ix = useIndex()
  const { homeHiddenSplits } = usePrefs()
  const now = today()
  const splits = ix.data.dayTypes.filter((t) => !t.archived && !homeHiddenSplits.includes(t.id))
  if (!splits.length) return null

  const rows = splits.map((t) => {
    const dates = [...new Set(ix.data.days.filter((d) => daySplitIds(d).includes(t.id) && d.date <= now).map((d) => d.date))].sort()
    const last = dates[dates.length - 1]
    const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d))
    return {
      t,
      last,
      since: last ? daysBetween(last, now) : null,
      avgGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
      count: dates.length,
    }
  })
  // never done first, then longest since; ties by name
  rows.sort((a, b) => (b.since ?? Infinity) - (a.since ?? Infinity) || a.t.name.localeCompare(b.t.name))

  return (
    <section className="section">
      <div className="inline">
        <h2 className="grow">Splits</h2>
        <a className="link-btn small" href="#/menu/splits">
          Edit
        </a>
      </div>
      <div className="stats stats-compact split-tiles">
        {rows.map((r) => {
          const late = r.since !== null && r.since > SPLIT_LATE_DAYS
          const cls = `stat split-tile${late ? ' tone-alert' : r.since !== null ? ' highlight' : ''}`
          const body = (
            <>
              <span className="stat-label split-tile-label">
                <span className="dot" style={{ background: r.t.color }} />
                <span className="ellipsis">{r.t.name}</span>
              </span>
              <span className={`stat-value${r.since === 0 ? ' stat-value-word' : ''}`}>{r.since === null ? '—' : r.since === 0 ? 'Today' : `${r.since}d`}</span>
              <span className="stat-sub">
                {!r.last ? 'Not done yet' : r.since === 0 ? 'Done today' : shortDate(r.last)}
                {r.avgGap !== null && `, every ${Math.round(r.avgGap * 10) / 10}d`}
              </span>
            </>
          )
          return (
            <div key={r.t.id} className={cls}>
              {body}
            </div>
          )
        })}
      </div>
    </section>
  )
}
