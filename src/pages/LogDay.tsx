import { daySplitIds } from '../lib/types'
import { useEffect, useRef, useState, type CSSProperties, useLayoutEffect, type InputHTMLAttributes } from 'react'
import { AutoTextarea, MuscleTags, PageHeader, Stars } from '../components/Bits'
import { DownIcon, UpIcon, CloseIcon, PlusIcon, RightIcon, StatsIcon } from '../components/Icons'
import { SaveStatus } from '../components/SaveStatus'
import { LockToggle } from '../components/LockToggle'
import { useDayLock } from '../lib/lock'
import { addedSets, addSet, deleteLog, deleteSet, moveLog, pruneEmptyLog, pruneEmptyLogs, setDaySplits, trashDay, updateDay } from '../lib/actions'
import { byName, lastTime, useIndex } from '../lib/derive'
import { daysBetween, durationMinutes, hhmm, isISODate, isLiveSession, loggingDate, longDate, nowTime, prettyDuration, prettySeconds, sessionTime, shortDate, timeOf, today } from '../lib/dates'
import { closeExercise, exerciseHref, markOpenedInApp, openChangeExercise, openExercise } from '../lib/nav'
import { setPref, usePrefs } from '../lib/prefs'
import { updateRow } from '../lib/store'
import type { GymSet, Log } from '../lib/types'
import { setTiming } from '../lib/stats'
import { fmtSet, fmtSets } from '../lib/units'

// Number field that keeps what you type ("4." or "") while the stored value is a number.
function NumInput({
  value,
  onChange,
  decimal,
  placeholder,
  label,
  autoFocus,
  className,
  next,
}: {
  next?: string // Enter moves to this input (selector within the same set row); otherwise closes the keyboard
  value: number | null
  onChange: (n: number | null) => void
  decimal?: boolean
  placeholder?: string
  label: string
  autoFocus?: boolean
  className?: string
}) {
  const [text, setText] = useState(value === null ? '' : String(value))
  useEffect(() => {
    const parsed = text.trim() === '' ? null : Number(text.replace(',', '.'))
    if (parsed !== value) setText(value === null ? '' : String(value))
  }, [value])
  return (
    <input
      className={`input num ${className ?? ''}`}
      inputMode={decimal ? 'decimal' : 'numeric'}
      enterKeyHint={next ? 'next' : 'done'}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        const target = next ? e.currentTarget.closest('[data-set]')?.querySelector<HTMLInputElement>(next) : null
        if (target) target.focus()
        else e.currentTarget.blur()
      }}
      placeholder={placeholder}
      autoFocus={autoFocus}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const t = decimal ? e.target.value.replace(/[^\d.,]/g, '') : e.target.value.replace(/\D/g, '')
        setText(t)
        const n = t.trim() === '' ? null : Number(t.replace(',', '.'))
        if (n === null || Number.isFinite(n)) onChange(n === null ? null : decimal ? n : Math.round(n))
      }}
    />
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={`check${checked ? ' on' : ''}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch-row">
      <span className="grow">{label}</span>
      <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

// A time box whose picker "Reset" clears it. iOS resets to the input's default value, and React
// keeps that equal to the current value, so Reset did nothing; we keep the default empty instead.
// iOS shows an empty time field as blank, so a `placeholder` is drawn over it while it's empty
function TimeInput({ placeholder, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (ref.current) ref.current.defaultValue = ''
  })
  if (!placeholder) return <input {...props} type="time" ref={ref} />
  const input = <input {...props} className={`${props.className ?? ''}${props.value ? '' : ' empty'}`} type="time" ref={ref} />
  return (
    <span className="time-field">
      {input}
      {!props.value && <span className="time-placeholder">{placeholder}</span>}
    </span>
  )
}

function SetRow({ set, n, date, focus, showSides, flash }: { set: GymSet; n: number; date: string; focus: boolean; showSides: boolean; flash: boolean }) {
  const [noteOpen, setNoteOpen] = useState(!!set.note)
  const patch = (p: Partial<GymSet>) => updateRow('sets', set.id, p)
  const missing = set.reps === null && addedSets.has(set.id)
  return (
    <div className={`set-row${flash ? ' just-added' : ''}${missing ? ' missing-reps' : ''}`} data-set={set.id}>
      <div className="set-main">
        <span className="set-n">{n}</span>
        <NumInput label={`Set ${n} weight`} decimal placeholder="Wt" value={set.weight} onChange={(weight) => patch({ weight })} className="weight" next="input.reps" />
        <button
          type="button"
          className="unit-btn"
          aria-label={`Unit ${set.unit}, tap to switch`}
          onClick={() => patch({ unit: set.unit === 'kg' ? 'lb' : 'kg' })}
        >
          {set.unit}
        </button>
        <span className="times">×</span>
        <NumInput label={`Set ${n} reps`} placeholder="Reps" value={set.reps} onChange={(reps) => patch({ reps })} autoFocus={focus} className="reps" />
        <button type="button" className="icon-btn set-remove" aria-label={`Remove set ${n}`} onClick={() => deleteSet(set.id)}>
          <CloseIcon />
        </button>
      </div>
      <div className="set-opts">
        <Check label="Each arm" checked={set.per_arm && !set.side} onChange={(v) => patch({ per_arm: v, side: null })} />
        {(showSides || set.side) && (
          <>
            <Check label="Left" checked={set.side === 'left'} onChange={(v) => patch({ side: v ? 'left' : null, per_arm: false })} />
            <Check label="Right" checked={set.side === 'right'} onChange={(v) => patch({ side: v ? 'right' : null, per_arm: false })} />
          </>
        )}
        {!noteOpen && (
          <button type="button" className="link-btn" onClick={() => setNoteOpen(true)}>
            + note
          </button>
        )}
        {set.done_at ? (
          <TimeInput
            className="set-time"
            aria-label={`Set ${n} time`}
            value={timeOf(set.done_at)}
            onChange={(e) => patch({ done_at: e.target.value ? sessionTime(date, e.target.value) : null })}
          />
        ) : (
          <button type="button" className="link-btn set-time-add" onClick={() => patch({ done_at: isLiveSession(date) ? new Date().toISOString() : sessionTime(date, timeOf(new Date().toISOString())) })}>
            + time
          </button>
        )}
      </div>
      {noteOpen && (
        <input
          className="input input-sm note-input"
          placeholder="Set note"
          value={set.note ?? ''}
          autoFocus={!set.note}
          onChange={(e) => patch({ note: e.target.value || null })}
        />
      )}
    </div>
  )
}

// Full screen for one exercise of a day: notes, last time, sets, then rating and Done.
export function ExerciseScreen({ date: routeDate, logId }: { date?: string; logId: string }) {
  const date = routeDate && isISODate(routeDate) ? routeDate : today()
  const ix = useIndex()
  const { displayUnit, sides } = usePrefs()
  const [focusSet, setFocusSet] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ id: string; text: string; warn?: boolean } | null>(null)
  const flashTimer = useRef(0)
  const [leaving, setLeaving] = useState<string | null>(null) // where we were going when the reps sheet opened
  const dayHref = `#/log/${date}`
  const lock = useDayLock(date)

  // Leaving with no sets logged (and no notes) removes the entry. Not when going to this
  // entry's Change screen or the exercise's History & charts (you come back to it).
  useEffect(
    () => () => {
      window.setTimeout(() => {
        const h = window.location.hash
        if (h.startsWith(exerciseHref(date, logId)) || h.startsWith('#/exercise/')) return
        pruneEmptyLog(logId)
      }, 0)
    },
    [date, logId],
  )

  const log = ix.data.logs.find((l) => l.id === logId)
  const sets = log ? (ix.setsOfLog.get(log.id) ?? []) : []
  const empties = log ? emptySets(ix, [log]) : []
  const emptiesRef = useRef(empties)
  emptiesRef.current = empties

  // Leaving (back arrow, tabs, any link) with a new set that has no reps: ask first.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]') as HTMLAnchorElement | null
      if (!a || !emptiesRef.current.length) return
      if (a.getAttribute('href') === window.location.hash) return
      e.preventDefault()
      e.stopPropagation()
      setLeaving(a.getAttribute('href'))
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  const go = (href: string | null) => {
    setLeaving(null)
    if (!href || href === dayHref) closeExercise(date)
    else window.location.hash = href
  }
  const done = () => (empties.length ? setLeaving(dayHref) : closeExercise(date))

  if (!log) {
    return (
      <div className="page">
        <PageHeader back={dayHref} title={<h1>Exercise</h1>} />
        <p className="empty">This exercise isn’t on this day any more.</p>
        <a className="btn btn-block" href={dayHref}>
          Back to the day
        </a>
      </div>
    )
  }

  const ex = ix.exercise.get(log.exercise_id)
  // Last time = every entry of this exercise on the most recent earlier day (it can be logged twice)
  const prev = lastTime(ix, log.exercise_id, date)
  const prevDate = prev ? ix.logDate(prev) : null
  const prevLogs = prevDate
    ? (ix.logsOfExercise.get(log.exercise_id) ?? []).filter((l) => ix.logDate(l) === prevDate).sort((a, b) => a.position - b.position)
    : []
  const prevSets = prevLogs.flatMap((l) => ix.setsOfLog.get(l.id) ?? [])
  const prevGap = prevDate ? daysBetween(prevDate, date) : null // days between last time and this day
  const prevRating = prevLogs.find((l) => l.rating)?.rating ?? null
  const prevNotes = prevLogs.map((l) => l.notes?.trim()).filter((n): n is string => !!n)
  const prevSetNotes = prevSets.map((s, i) => ({ s, n: i + 1 })).filter(({ s }) => s.note?.trim())
  const timing = setTiming(sets)
  const dayLogs = ix.logsOfDay.get(log.day_id) ?? []
  const pos = dayLogs.findIndex((l) => l.id === log.id)
  // Left / Right checkboxes: remembered per exercise, and always on when a set already uses them
  const showSides = sides[log.exercise_id] ?? sets.some((s) => s.side)

  return (
    <div className="page">
      <PageHeader
        back={dayHref}
        onBack={() => go(dayHref)}
        title={<h1 className="ellipsis">{ex?.name ?? 'Unknown exercise'}</h1>}
        right={
          <span className="inline head-right">
            {lock.past && <LockToggle locked={lock.locked} onUnlock={lock.unlock} onLock={lock.lock} />}
            <SaveStatus />
          </span>
        }
      />
      <div className="ex-screen-meta">
        <p className="hint grow">
          {loggingDate(date)}
          {dayLogs.length > 1 ? `, exercise ${pos + 1} of ${dayLogs.length}` : ''}
        </p>
        <a className="btn btn-sm ex-history-btn" href={`#/exercise/${log.exercise_id}`}>
          <StatsIcon /> History
        </a>
      </div>
      {!lock.locked && (
        <div className="ex-actions">
          <button type="button" className="link-btn" onClick={() => openChangeExercise(date, log.id)}>
            Change exercise
          </button>
          <button
            type="button"
            className="link-btn danger-link"
            onClick={() => {
              if (!confirm(`Remove ${ex?.name ?? 'this exercise'} and its ${sets.length} sets from this day?`)) return
              closeExercise(date)
              deleteLog(log.id)
            }}
          >
            Remove exercise
          </button>
        </div>
      )}

      {lock.locked && <p className="lock-note">Past day, view only. Tap the pencil to edit.</p>}
      <fieldset className="lock-scope" disabled={lock.locked}>
      <section className="section card card-pad">
        <MuscleTags exerciseId={log.exercise_id} />
        {ex && (
          <label className="field">
            <span>Machine notes</span>
            <AutoTextarea
              className="input"
              rows={2}
              placeholder="Seat height, pin position, cues…"
              value={ex.notes ?? ''}
              onChange={(e) => updateRow('exercises', ex.id, { notes: e.target.value || null })}
            />
          </label>
        )}
        <div className="last-time">
          <span className="last-label">
            Last time{prevDate ? `, ${shortDate(prevDate)}` : ''}
            {prevRating ? <Stars value={prevRating} /> : null}
            {prevGap !== null && (
              <span className="last-gap">
                {prevGap} day{prevGap === 1 ? '' : 's'} ago
              </span>
            )}
          </span>
          {prevDate ? (
            <>
              <span>{fmtSets(prevSets, displayUnit, ', ') || 'No sets'}</span>
              {prevNotes.map((n, i) => (
                <p key={i} className="last-note">
                  {n}
                </p>
              ))}
              {prevSetNotes.map(({ s, n }) => (
                <p key={s.id} className="last-note">
                  <span className="last-note-set">
                    Set {n}: {fmtSet(s, displayUnit)}
                  </span>{' '}
                  {s.note!.trim()}
                </p>
              ))}
            </>
          ) : (
            <span>First time</span>
          )}
        </div>
      </section>

      <section className="section card card-pad">
        <div className="inline">
          <h2 className="grow">Sets</h2>
          <Switch
            label="Left / right"
            checked={showSides}
            onChange={(v) => setPref('sides', { ...sides, [log.exercise_id]: v })}
          />
        </div>
        {sets.length === 0 && <p className="hint">No sets yet.</p>}
        {sets.map((s, i) => (
          <SetRow key={s.id} set={s} n={i + 1} date={date} focus={s.id === focusSet} showSides={showSides} flash={flash?.id === s.id} />
        ))}
        {timing && (
          <p className="set-timing">
            <strong>{prettySeconds(timing.durationSec)}</strong> from first to last set, about{' '}
            <strong>{prettySeconds(timing.avgRestSec)}</strong> between sets
          </p>
        )}
        <button
          type="button"
          className={`btn btn-block btn-big add-set${flash ? (flash.warn ? ' warn' : ' done') : ''}`}
          onClick={() => {
            const show = (f: { id: string; text: string; warn?: boolean }) => {
              setFlash(f)
              clearTimeout(flashTimer.current)
              flashTimer.current = window.setTimeout(() => setFlash(null), 1600)
            }
            // the last set still has no reps: point at it instead of adding another (stops double taps)
            const last = sets[sets.length - 1]
            if (last && last.reps === null) {
              focusReps(last.id)
              show({ id: last.id, text: `Add reps to set ${sets.length} first`, warn: true })
              return
            }
            const id = addSet(log.id)
            setFocusSet(id)
            navigator.vibrate?.(12)
            show({ id, text: `Set ${sets.length + 1} added` })
          }}
        >
          {flash?.text ?? (
            <>
              <PlusIcon /> Add set
            </>
          )}
        </button>
      </section>

      <section className="section card card-pad ex-finish">
        <label className="field">
          <span>Exercise notes</span>
          <AutoTextarea
            className="input"
            rows={2}
            value={log.notes ?? ''}
            onChange={(e) => updateRow('logs', log.id, { notes: e.target.value || null })}
          />
        </label>
        <div className={`rate-row${log.rating ? '' : ' unrated'}`}>
          <span className="small">{log.rating ? 'Rating' : 'Rate this exercise'}</span>
          <Stars value={log.rating} onChange={(rating) => updateRow('logs', log.id, { rating }, true)} />
        </div>
      </section>
      </fieldset>
      <button type="button" className="btn btn-primary btn-block btn-big" onClick={done}>
        Done
      </button>


      {leaving !== null && empties.length > 0 && (
        <MissingRepsSheet
          items={empties}
          onFill={() => {
            setLeaving(null)
            window.setTimeout(() => focusReps(empties[0].s.id), 50)
          }}
          onDelete={() => {
            empties.forEach(({ s }) => deleteSet(s.id))
            go(leaving)
          }}
          onKeep={() => {
            empties.forEach(({ s }) => addedSets.delete(s.id))
            go(leaving)
          }}
        />
      )}
    </div>
  )
}

// One exercise on the day screen: a plain row that opens its own screen (nothing expands here).
function ExerciseLink({ log, date, isFirst, isLast, locked }: { log: Log; date: string; isFirst: boolean; isLast: boolean; locked?: boolean }) {
  const ix = useIndex()
  const { displayUnit } = usePrefs()
  const ex = ix.exercise.get(log.exercise_id)
  const muscle = ex?.primary_muscle_id ? ix.muscle.get(ex.primary_muscle_id) : undefined
  const sets = ix.setsOfLog.get(log.id) ?? []
  const timing = setTiming(sets)
  return (
    <div className="log-card log-link-row">
      <a className="log-card-head log-link" href={exerciseHref(date, log.id)} onClick={markOpenedInApp}>
        <span className="muscle-bar" style={{ background: muscle?.color }} aria-hidden />
        <span className="grow">
          <span className="log-card-title">{ex?.name ?? 'Unknown exercise'}</span>
          <span className="sets-inline">
            {sets.length ? fmtSets(sets, displayUnit) : 'No sets yet'}
            {timing && <span className="muted">, {prettySeconds(timing.durationSec)}</span>}
          </span>
          {log.rating ? <Stars value={log.rating} /> : <span className="muted small">Not rated</span>}
        </span>
        <RightIcon />
      </a>
      {!locked && (
      <div className="reorder">
        <button type="button" className="icon-btn" aria-label={`Move ${ex?.name ?? 'exercise'} up`} disabled={isFirst} onClick={() => moveLog(log.id, -1)}>
          <UpIcon />
        </button>
        <button type="button" className="icon-btn" aria-label={`Move ${ex?.name ?? 'exercise'} down`} disabled={isLast} onClick={() => moveLog(log.id, 1)}>
          <DownIcon />
        </button>
      </div>
      )}
    </div>
  )
}

function focusReps(setId: string) {
  const input = document.querySelector<HTMLInputElement>(`[data-set="${setId}"] input.reps`)
  input?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  input?.focus()
}

// Sets added on this screen that still have no reps.
function emptySets(ix: ReturnType<typeof useIndex>, logs: Log[]) {
  return logs.flatMap((l) =>
    (ix.setsOfLog.get(l.id) ?? [])
      .map((s, i) => ({ s, n: i + 1, log: l }))
      .filter(({ s }) => s.reps === null && addedSets.has(s.id)),
  )
}

// Shown when leaving the day while a new set has no reps.
function MissingRepsSheet({
  items,
  onFill,
  onDelete,
  onKeep,
}: {
  items: { s: GymSet; n: number; log: Log }[]
  onFill: () => void
  onDelete: () => void
  onKeep: () => void
}) {
  const ix = useIndex()
  return (
    <div className="sheet-backdrop" onClick={onFill}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="missing-reps-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="missing-reps-title">No reps entered</h3>
        <p className="muted">
          {items.length === 1 ? 'This set has' : 'These sets have'} no rep count. Fill {items.length === 1 ? 'it' : 'them'} in,
          or delete {items.length === 1 ? 'it' : 'them'} if added by mistake?
        </p>
        <ul className="sheet-list">
          {items.map(({ s, n, log }) => (
            <li key={s.id}>
              {ix.exercise.get(log.exercise_id)?.name ?? 'Exercise'}, set {n}
              {s.weight !== null ? `, ${s.weight}${s.unit}` : ''}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-primary btn-block btn-big" onClick={onFill}>
          Fill in reps
        </button>
        <button type="button" className="btn btn-danger btn-block" onClick={onDelete}>
          Delete {items.length === 1 ? 'empty set' : `${items.length} empty sets`}
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onKeep}>
          Keep without reps
        </button>
      </div>
    </div>
  )
}

// The day's splits (Push, Pull, Legs…): tap to toggle, more than one allowed. New splits are only
// added in Menu → Splits (never created from here).
function SplitPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const ix = useIndex()
  const options = ix.data.dayTypes.filter((t) => !t.archived || value.includes(t.id)).sort(byName)
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])
  return (
    <div className="field">
      <span>Splits</span>
      {options.length ? (
        <div className="chips split-chips">
          {options.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`chip${value.includes(t.id) ? ' on' : ''}`}
              style={{ '--tag-color': t.color } as CSSProperties}
              aria-pressed={value.includes(t.id)}
              onClick={() => toggle(t.id)}
            >
              {t.name}
            </button>
          ))}
        </div>
      ) : null}
      <a className="link-btn small split-manage" href="#/menu/splits">
        {options.length ? 'Edit splits' : 'Add splits in Menu → Splits'}
      </a>
    </div>
  )
}

export function LogDay({ date: routeDate, focusLog }: { date?: string; focusLog?: string }) {
  const date = routeDate && isISODate(routeDate) ? routeDate : today()
  const ix = useIndex()
  const day = ix.dayByDate.get(date)
  const logs = day ? (ix.logsOfDay.get(day.id) ?? []) : []
  const lock = useDayLock(date)

  // clear out exercises that were added but never got a set
  useEffect(() => {
    pruneEmptyLogs()
  }, [])

  // old links (#/log/<date>?log=<id>) open that exercise's screen
  useEffect(() => {
    if (focusLog && logs.some((l) => l.id === focusLog)) openExercise(date, focusLog, true)
  }, [focusLog])

  const dur = durationMinutes(day?.check_in ?? null, day?.check_out ?? null)

  return (
    <div className="page has-bottom-action">
      <PageHeader
        back="#/"
        title={<h1 className="ellipsis">{loggingDate(date)}</h1>}
        right={
          <span className="inline head-right">
            {lock.past && <LockToggle locked={lock.locked} onUnlock={lock.unlock} onLock={lock.lock} />}
            <SaveStatus />
          </span>
        }
      />
      {lock.locked && <p className="lock-note">Past day, view only. Tap the pencil to edit.</p>}
      {!lock.locked && (
        <div className="bottom-action">
          <a className="btn btn-primary btn-block btn-big" href={`#/log/${date}/add`}>
            Add exercise
          </a>
        </div>
      )}

      <section className="section day-flat">
        <label className="field">
          <span>Date</span>
          <input
            className="input"
            type="date"
            value={date}
            max={today()}
            onChange={(e) => e.target.value && window.location.replace(`#/log/${e.target.value}`)}
          />
        </label>
        <fieldset className="lock-scope lock-inline" disabled={lock.locked}>
        <div className="times-grid">
          {(['check_in', 'check_out'] as const).map((k) => (
            <div className="field" key={k}>
              <span>{k === 'check_in' ? 'Check-in' : 'Check-out'}</span>
              <div className="inline">
                <TimeInput
                  className="input grow"
                  placeholder="Not set"
                  aria-label={k === 'check_in' ? 'Check-in' : 'Check-out'}
                  value={hhmm(day?.[k] ?? null)}
                  onChange={(e) => updateDay(date, { [k]: e.target.value || null })}
                />
                <button type="button" className="btn btn-sm now-btn" onClick={() => updateDay(date, { [k]: nowTime() })}>
                  Now
                </button>
              </div>
            </div>
          ))}
        </div>
        {dur !== null && <p className="hint">Duration {prettyDuration(dur)}</p>}
        <SplitPicker value={day ? daySplitIds(day) : []} onChange={(ids) => setDaySplits(date, ids)} />
        <label className="check check-lg">
          <input type="checkbox" checked={!!day?.pre_workout} onChange={(e) => updateDay(date, { pre_workout: e.target.checked })} />
          Took pre-workout
        </label>
        </fieldset>
      </section>

      <section className="section">
        <h2>Exercises</h2>
        {logs.length === 0 ? (
          <p className="hint">{lock.locked ? 'Nothing was logged on this day.' : 'Nothing logged for this day yet. Tap “Add exercise” below.'}</p>
        ) : (
          <div className="exercise-list">
            {logs.map((l, i) => (
              <ExerciseLink key={l.id} log={l} date={date} isFirst={i === 0} isLast={i === logs.length - 1} locked={lock.locked} />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <h2>How it went</h2>
        <fieldset className="lock-scope day-wrap" disabled={lock.locked}>
          <div className="field">
            <span>Day rating</span>
            <Stars value={day?.rating ?? null} onChange={(rating) => updateDay(date, { rating })} />
          </div>
          <label className="field">
            <span>Notes for the day</span>
            <AutoTextarea
              className="input"
              rows={2}
              value={day?.notes ?? ''}
              onChange={(e) => updateDay(date, { notes: e.target.value || null })}
            />
          </label>
        </fieldset>
      </section>

      {day && !lock.locked && (
        <button
          type="button"
          className="btn btn-danger btn-block"
          onClick={() => {
            const n = logs.reduce((sum, l) => sum + (ix.setsOfLog.get(l.id)?.length ?? 0), 0)
            if (!confirm(`Delete ${longDate(date)} (${logs.length} exercise${logs.length === 1 ? '' : 's'}, ${n} set${n === 1 ? '' : 's'})? It goes to Menu → Recently deleted, where you can restore it.`)) return
            trashDay(day.id)
            window.location.replace('#/')
          }}
        >
          Delete this day
        </button>
      )}
    </div>
  )
}
