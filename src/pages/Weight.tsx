import { useState } from 'react'
import { PageHeader, Stat } from '../components/Bits'
import { Chart } from '../components/Chart'
import { addDays, daysBetween, longDate, shortDate, today } from '../lib/dates'
import { deleteWeight, saveWeight } from '../lib/actions'
import { useIndex } from '../lib/derive'
import { setPref, usePrefs, type WeightRange } from '../lib/prefs'
import type { BodyWeight, Unit } from '../lib/types'
import { convert, num } from '../lib/units'

// Body weight: a quick morning weigh-in (Home card + this page) and a trend chart.

const STEP = 0.1
const round1 = (n: number) => Math.round(n * 10) / 10

function useWeights() {
  const ix = useIndex()
  const { weightUnit } = usePrefs()
  const list = [...(ix.data.weights ?? [])].sort((a, b) => a.date.localeCompare(b.date)) // oldest first
  const value = (w: BodyWeight) => round1(convert(Number(w.weight), w.unit, weightUnit))
  return { list, value, unit: weightUnit }
}

// Average of the readings in the 7 days ending on `date` (null if none).
function trendAt(list: BodyWeight[], value: (w: BodyWeight) => number, date: string) {
  const from = addDays(date, -6)
  const win = list.filter((w) => w.date >= from && w.date <= date)
  return win.length ? win.reduce((s, w) => s + value(w), 0) / win.length : null
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${num(Math.abs(n))}`

// The weigh-in form: a big number prefilled with your last weight, − / + to nudge it, Save.
function WeighInForm({
  date,
  initial,
  unit,
  editing,
  onSaved,
  onCancel,
}: {
  date: string
  initial: number | null
  unit: Unit
  editing?: BodyWeight
  onSaved?: () => void
  onCancel?: () => void
}) {
  const [text, setText] = useState(initial === null ? '' : num(initial))
  const n = Number(text.replace(',', '.'))
  const valid = text.trim() !== '' && Number.isFinite(n) && n >= 20 && n <= 800
  const nudge = (d: number) => setText(num(round1((valid ? n : (initial ?? 0)) + d)))
  const save = () => {
    if (!valid) return
    saveWeight(date, round1(n), unit)
    navigator.vibrate?.(12)
    onSaved?.()
  }
  return (
    <div className="weigh-form">
      <div className="weigh-row">
        <button type="button" className="weigh-step" aria-label={`Minus ${STEP}`} onClick={() => nudge(-STEP)}>
          −
        </button>
        <label className="weigh-value">
          <input
            className="weigh-input"
            inputMode="decimal"
            enterKeyHint="done"
            aria-label={`Weight in ${unit}`}
            placeholder={unit === 'lb' ? '170' : '75'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <span className="weigh-unit">{unit}</span>
        </label>
        <button type="button" className="weigh-step" aria-label={`Plus ${STEP}`} onClick={() => nudge(STEP)}>
          +
        </button>
      </div>
      <button type="button" className="btn btn-primary btn-block btn-big" disabled={!valid} onClick={save}>
        {editing ? 'Save changes' : 'Save'}
      </button>
      {editing && (
        <div className="inline">
          <button type="button" className="btn btn-ghost grow" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-ghost danger-text"
            onClick={() => {
              if (!confirm(`Delete the weight for ${longDate(editing.date)}?`)) return
              deleteWeight(editing.id)
              onCancel?.()
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  )
}

// Home: asks for today's weight until it's logged, then shows a one-line summary.
export function WeighInCard() {
  const { list, value, unit } = useWeights()
  const now = today()
  const todays = list.find((w) => w.date === now)
  const before = [...list].reverse().find((w) => w.date < now)
  if (todays) {
    const diff = before ? value(todays) - value(before) : null
    return (
      <a className="section card weigh-done" href="#/weight">
        <span className="grow">
          <span className="muted small">Today’s weight</span>
          <strong className="weigh-done-value">
            {num(value(todays))} {unit}
          </strong>
        </span>
        {diff !== null && (
          <span className="muted small">
            {signed(round1(diff))} since {daysBetween(before!.date, now) === 1 ? 'yesterday' : shortDate(before!.date)}
          </span>
        )}
      </a>
    )
  }
  return (
    <section className="section card card-pad weigh-card">
      <div className="inline">
        <h2 className="grow">Morning weigh-in</h2>
        <a className="link-btn small" href="#/weight">
          Graph
        </a>
      </div>
      <WeighInForm key={list.length} date={now} initial={before ? value(before) : null} unit={unit} />
    </section>
  )
}

const RANGES: { value: WeightRange; label: string; days?: number }[] = [
  { value: '30d', label: '30 days', days: 30 },
  { value: '90d', label: '90 days', days: 90 },
  { value: '1y', label: '1 year', days: 365 },
  { value: 'all', label: 'All' },
]

export function Weight() {
  const { list, value, unit } = useWeights()
  const { weightRange, weightLine } = usePrefs()
  const now = today()
  const [date, setDate] = useState(now)
  const [formKey, setFormKey] = useState(0)
  const entry = list.find((w) => w.date === date)
  const before = [...list].reverse().find((w) => w.date < date)
  const latest = list[list.length - 1]
  const reset = () => (setDate(now), setFormKey((k) => k + 1))

  const trendNow = latest ? trendAt(list, value, latest.date) : null
  const change = (days: number) => {
    if (!latest) return null
    const then = trendAt(list, value, addDays(latest.date, -days))
    return trendNow !== null && then !== null ? round1(trendNow - then) : null
  }
  const ch7 = change(7)
  const ch30 = change(30)

  const range = RANGES.find((r) => r.value === weightRange) ?? RANGES[1]
  const from = range.days ? addDays(now, -(range.days - 1)) : '0000'
  const points = list
    .filter((w) => w.date >= from)
    .map((w) => ({ date: w.date, value: round1(weightLine === 'avg' ? trendAt(list, value, w.date)! : value(w)) }))

  return (
    <div className="page">
      <PageHeader title={<h1 className="large-title">Weight</h1>} />

      <section className="section card card-pad weigh-card">
        <div className="inline">
          <h2 className="grow">{entry ? (date === now ? 'Today’s weight' : 'Edit weight') : date === now ? 'Morning weigh-in' : 'Add weight'}</h2>
          <div className="segmented segmented-sm" role="radiogroup" aria-label="Unit">
            {(['lb', 'kg'] as const).map((u) => (
              <button key={u} role="radio" aria-checked={unit === u} onClick={() => (setPref('weightUnit', u), setFormKey((k) => k + 1))}>
                {u}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Date</span>
          <input
            className="input"
            type="date"
            value={date}
            max={now}
            onChange={(e) => e.target.value && (setDate(e.target.value), setFormKey((k) => k + 1))}
          />
        </label>
        <WeighInForm
          key={`${date}-${formKey}-${unit}`}
          date={date}
          initial={entry ? value(entry) : before ? value(before) : latest ? value(latest) : null}
          unit={unit}
          editing={entry}
          onSaved={() => date !== now && reset()}
          onCancel={reset}
        />
      </section>

      <section className="stats stats-3 stats-compact">
        <Stat label="Latest" value={latest ? num(value(latest)) : '—'} sub={latest ? `${unit} · ${shortDate(latest.date)}` : 'no entries yet'} highlight />
        <Stat label="7 days" value={ch7 === null ? '—' : signed(ch7)} sub={ch7 === null ? 'need more days' : `${unit} change`} />
        <Stat label="30 days" value={ch30 === null ? '—' : signed(ch30)} sub={ch30 === null ? 'need more days' : `${unit} change`} />
      </section>

      <section className="section card card-pad weigh-chart">
        <div className="segmented" role="radiogroup" aria-label="Line">
          {(
            [
              ['avg', '7-day average'],
              ['daily', 'Daily'],
            ] as const
          ).map(([v, label]) => (
            <button key={v} role="radio" aria-checked={weightLine === v} onClick={() => setPref('weightLine', v)}>
              {label}
            </button>
          ))}
        </div>
        <Chart
          key={`${weightLine}-${weightRange}-${unit}`}
          kind="line"
          label={weightLine === 'avg' ? `Weight, 7-day average (${unit})` : `Weight (${unit})`}
          points={points}
          format={(v) => `${num(v)} ${unit}`}
        />
        <div className="segmented" role="radiogroup" aria-label="Range">
          {RANGES.map((r) => (
            <button key={r.value} role="radio" aria-checked={weightRange === r.value} onClick={() => setPref('weightRange', r.value)}>
              {r.label}
            </button>
          ))}
        </div>
        <p className="hint">The 7-day average smooths out daily water swings, so it shows the real trend. Changes compare 7-day averages.</p>
      </section>

      {list.length > 0 && (
        <section className="section">
          <h2>History</h2>
          <div className="card">
            <div className="list">
              {[...list].reverse().map((w, i, rev) => {
                const prev = rev[i + 1]
                const diff = prev ? round1(value(w) - value(prev)) : null
                return (
                  <button
                    key={w.id}
                    type="button"
                    className="row row-link weigh-hist"
                    onClick={() => {
                      setDate(w.date)
                      setFormKey((k) => k + 1)
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  >
                    <span className="grow row-title">{longDate(w.date)}</span>
                    {diff !== null && <span className="muted small">{signed(diff)}</span>}
                    <strong className="weigh-hist-value">
                      {num(value(w))} {unit}
                    </strong>
                  </button>
                )
              })}
            </div>
          </div>
          <p className="hint">Tap a day to change or delete it.</p>
        </section>
      )}
    </div>
  )
}
