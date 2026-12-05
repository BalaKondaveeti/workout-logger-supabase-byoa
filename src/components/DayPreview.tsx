import { useState } from 'react'
import { Stars } from './Bits'
import { DayMeta, dayTimes } from './Feed'
import { durationMinutes, loggingDate, prettyDuration } from '../lib/dates'
import { useIndex } from '../lib/derive'
import { usePrefs } from '../lib/prefs'
import { fmtSets } from '../lib/units'

// Tapping a calendar day shows a summary first; "Open day" goes to the day itself.
export function useDayPreview() {
  const [date, setDate] = useState<string | null>(null)
  return { open: (d: string) => setDate(d), sheet: date ? <DayPreview date={date} onClose={() => setDate(null)} /> : null }
}

function DayPreview({ date, onClose }: { date: string; onClose: () => void }) {
  const ix = useIndex()
  const { displayUnit } = usePrefs()
  const day = ix.dayByDate.get(date)
  const logs = day ? (ix.logsOfDay.get(day.id) ?? []) : []
  const sets = logs.reduce((n, l) => n + (ix.setsOfLog.get(l.id)?.length ?? 0), 0)
  const dur = day ? durationMinutes(day.check_in, day.check_out) : null
  const open = () => {
    onClose()
    window.location.hash = `#/log/${date}`
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall day-preview" role="dialog" aria-modal="true" aria-label={loggingDate(date)} onClick={(e) => e.stopPropagation()}>
        <h3>{loggingDate(date)}</h3>
        {day ? (
          <>
            {(dayTimes(day) || dur !== null) && (
              <p className="muted">
                {dayTimes(day)}
                {dur !== null ? ` (${prettyDuration(dur)})` : ''}
              </p>
            )}
            <DayMeta day={day} exercises={logs.length} sets={sets} />
            {logs.length > 0 && (
              <div className="list day-preview-list">
                {logs.map((l) => {
                  const ex = ix.exercise.get(l.exercise_id)
                  const m = ex?.primary_muscle_id ? ix.muscle.get(ex.primary_muscle_id) : undefined
                  const s = ix.setsOfLog.get(l.id) ?? []
                  return (
                    <div key={l.id} className="row log-row">
                      <span className="muscle-bar" style={{ background: m?.color }} aria-hidden />
                      <div className="row-main">
                        <span className="row-title">
                          {ex?.name ?? 'Unknown exercise'} <Stars value={l.rating} />
                        </span>
                        <div className="sets-inline">{s.length ? fmtSets(s, displayUnit) : 'No sets'}</div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        ) : (
          <p className="muted">No workout logged on this day.</p>
        )}
        <button type="button" className="btn btn-primary btn-block btn-big" onClick={open}>
          Open day
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
