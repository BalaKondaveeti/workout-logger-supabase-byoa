import { isLiveSession } from './dates'
import { buildIndex, lastTime } from './derive'
import { deleteRow, getData, insertRow, updateRow, uuid } from './store'
import { daySplitIds } from './types'
import type { Day, DayType, Exercise, GymSet, Log, Muscle, Unit } from './types'

// Higher-level writes used by the screens. All go through the store's queue.

const ix = () => buildIndex(getData()!)

// The day row for a date, created on first use.
export function ensureDay(date: string): string {
  const existing = ix().dayByDate.get(date)
  if (existing) return existing.id
  const day: Day = {
    id: uuid(),
    date,
    check_in: null,
    check_out: null,
    pre_workout: false,
    pre_workout_note: null,
    rating: null,
    notes: null,
  }
  insertRow('days', day)
  return day.id
}

export function updateDay(date: string, patch: Partial<Day>) {
  updateRow('days', ensureDay(date), patch)
}

export function addLog(date: string, exerciseId: string): string {
  const dayId = ensureDay(date)
  const logs = ix().logsOfDay.get(dayId) ?? []
  const log: Log = {
    id: uuid(),
    day_id: dayId,
    exercise_id: exerciseId,
    position: logs.length ? Math.max(...logs.map((l) => l.position)) + 1 : 0,
    rating: null,
    notes: null,
  }
  insertRow('logs', log)
  return log.id
}

// Sets added since the app opened. Only these are checked for missing reps when leaving a day
// (older sets with blank reps are left alone).
export const addedSets = new Set<string>()

// Set 1 copies set 1 of last time; later sets copy the set above (weight, unit, each-arm, side).
// Reps are left blank to be typed for every set.
export function addSet(logId: string): string {
  const index = ix()
  const log = index.data.logs.find((l) => l.id === logId)!
  const sets = index.setsOfLog.get(logId) ?? []
  const above = sets[sets.length - 1]
  let template: Pick<GymSet, 'weight' | 'unit' | 'per_arm' | 'side'> | undefined = above
  if (!template) {
    const prev = lastTime(index, log.exercise_id, index.logDate(log))
    template = prev ? index.setsOfLog.get(prev.id)?.[0] : undefined
  }
  const set: GymSet = {
    id: uuid(),
    log_id: logId,
    position: above ? above.position + 1 : 0,
    weight: template?.weight ?? null,
    unit: template?.unit ?? index.exercise.get(log.exercise_id)?.default_unit ?? 'lb',
    reps: null,
    per_arm: template?.per_arm ?? false,
    side: template?.side ?? null,
    note: null,
    // stamped while that day's session is live (that day, or until 6am after it); back-filled days
    // get no time (add one by hand)
    done_at: isLiveSession(index.logDate(log)) ? new Date().toISOString() : null,
  }
  insertRow('sets', set)
  addedSets.add(set.id)
  return set.id
}

export const deleteLog = (id: string) => deleteRow('logs', id)

// An exercise entry with no sets and no notes is just a placeholder: it isn't kept.
// (One with a note but no sets stays, e.g. "skipped, machine taken".)
function isEmptyLog(d: NonNullable<ReturnType<typeof getData>>, l: Log) {
  return !l.notes?.trim() && !d.sets.some((s) => s.log_id === l.id)
}

// Removes one entry if it's empty.
export function pruneEmptyLog(id: string) {
  const d = getData()
  const l = d?.logs.find((x) => x.id === id)
  if (d && l && isEmptyLog(d, l)) deleteLog(id)
}

// Removes every empty entry on live days (days in Recently deleted are left alone).
export function pruneEmptyLogs() {
  const d = getData()
  if (!d) return
  const live = new Set(d.days.filter((x) => !x.deleted_at).map((x) => x.id))
  for (const l of d.logs) if (live.has(l.day_id) && isEmptyLog(d, l)) deleteLog(l.id)
}
// Deleting a day moves it to Menu → Recently deleted; only "Delete permanently" there removes it.
export const trashDay = (id: string) => updateRow('days', id, { deleted_at: new Date().toISOString() }, true)

// Permanent delete (manual only, from Recently deleted). Logs and sets cascade.
export const deleteDayForever = (id: string) => deleteRow('days', id)

// Restore a deleted day. If that date already has a live day, its exercises are moved into
// it (appended) and empty day fields are filled in; the emptied row stays deleted (never hard-deleted here).
export function restoreDay(id: string) {
  const raw = getData()!
  const day = raw.days.find((d) => d.id === id)
  if (!day) return
  const index = ix()
  const live = index.dayByDate.get(day.date)
  if (!live) return updateRow('days', id, { deleted_at: null }, true)

  const liveLogs = index.logsOfDay.get(live.id) ?? []
  let pos = liveLogs.length ? Math.max(...liveLogs.map((l) => l.position)) + 1 : 0
  raw.logs
    .filter((l) => l.day_id === id)
    .sort((a, b) => a.position - b.position)
    .forEach((l) => updateRow('logs', l.id, { day_id: live.id, position: pos++ }, true))

  const patch: Partial<Day> = {}
  if (!live.check_in && day.check_in) patch.check_in = day.check_in
  if (!live.check_out && day.check_out) patch.check_out = day.check_out
  if (!live.rating && day.rating) patch.rating = day.rating
  if (!live.pre_workout && day.pre_workout) patch.pre_workout = true
  if (day.notes && day.notes !== live.notes) patch.notes = live.notes ? `${live.notes}\n\n${day.notes}` : day.notes
  if (Object.keys(patch).length) updateRow('days', live.id, patch, true)
}
export const deleteSet = (id: string) => deleteRow('sets', id)

export function moveLog(logId: string, dir: -1 | 1) {
  const index = ix()
  const log = index.data.logs.find((l) => l.id === logId)!
  const logs = index.logsOfDay.get(log.day_id) ?? []
  const i = logs.findIndex((l) => l.id === logId)
  const j = i + dir
  if (j < 0 || j >= logs.length) return
  // renumber the whole day so positions are unique
  const order = [...logs]
  ;[order[i], order[j]] = [order[j], order[i]]
  order.forEach((l, pos) => l.position !== pos && updateRow('logs', l.id, { position: pos }))
}

export function createMuscle(name: string, color: string): string {
  const m: Muscle = { id: uuid(), name: name.trim(), color, archived: false }
  insertRow('muscles', m)
  return m.id
}

export function createExercise(input: {
  name: string
  primary_muscle_id: string | null
  notes: string
  default_unit: Unit
}): string {
  const e: Exercise = {
    id: uuid(),
    name: input.name.trim(),
    primary_muscle_id: input.primary_muscle_id,
    notes: input.notes.trim() || null,
    default_unit: input.default_unit,
    archived: false,
  }
  insertRow('exercises', e)
  return e.id
}

// Palette for new muscles: picked in order, skipping colors already used.
export const MUSCLE_COLORS = [
  '#e4572e', '#2e86de', '#3fa7d6', '#1b4f72', '#f39c12', '#8e44ad', '#c0399b',
  '#7f8c8d', '#27ae60', '#16a085', '#d35400', '#6ab04c', '#f1c40f', '#e17055',
]

export function createDayType(name: string): string {
  const used = new Set(getData()!.dayTypes.map((t) => t.color.toLowerCase()))
  const color = MUSCLE_COLORS.find((c) => !used.has(c)) ?? MUSCLE_COLORS[getData()!.dayTypes.length % MUSCLE_COLORS.length]
  const t: DayType = { id: uuid(), name: name.trim(), color, archived: false }
  insertRow('dayTypes', t)
  return t.id
}

// Permanently removes a split. Days tagged with it keep their other splits (the list column has
// no foreign key, so it is cleaned here; the older type_id is cleared by the database).
export function deleteDayType(id: string) {
  for (const d of getData()!.days) {
    if (!daySplitIds(d).includes(id)) continue
    const rest = daySplitIds(d).filter((t) => t !== id)
    updateRow('days', d.id, { type_ids: rest, type_id: rest[0] ?? null }, true)
  }
  deleteRow('dayTypes', id)
}

// Sets all of a day's splits (first one also kept in type_id for older data).
export function setDaySplits(date: string, ids: string[]) {
  updateDay(date, { type_ids: ids, type_id: ids[0] ?? null })
}

export function nextMuscleColor() {
  const used = new Set(getData()!.muscles.map((m) => m.color.toLowerCase()))
  return MUSCLE_COLORS.find((c) => !used.has(c)) ?? MUSCLE_COLORS[getData()!.muscles.length % MUSCLE_COLORS.length]
}

// ---------- merging exercises ----------
// Moves every log of `sourceId` (deleted days included) to `targetId`, gives the target the
// chosen name, appends the source's machine notes, takes the source's muscle if the target has
// none, and hides the source (never deleted). The last merge can be undone while the app stays open.

export type MergeRecord = {
  sourceId: string
  targetId: string
  sourceName: string
  logIds: string[]
  prevTarget: Pick<Exercise, 'name' | 'notes' | 'primary_muscle_id'>
  sourceWasArchived: boolean
}

export let lastMerge: MergeRecord | null = null

export function mergeExercises(sourceId: string, targetId: string, name: string): MergeRecord {
  const data = getData()!
  const source = data.exercises.find((e) => e.id === sourceId)!
  const target = data.exercises.find((e) => e.id === targetId)!
  const logIds = data.logs.filter((l) => l.exercise_id === sourceId).map((l) => l.id)
  for (const id of logIds) updateRow('logs', id, { exercise_id: targetId }, true)

  const patch: Partial<Exercise> = {}
  if (name.trim() && name.trim() !== target.name) patch.name = name.trim()
  const srcNotes = source.notes?.trim()
  if (srcNotes && !(target.notes ?? '').includes(srcNotes)) {
    patch.notes = target.notes?.trim() ? `${target.notes.trim()}\n\n${source.name}: ${srcNotes}` : srcNotes
  }
  if (!target.primary_muscle_id && source.primary_muscle_id) patch.primary_muscle_id = source.primary_muscle_id
  if (Object.keys(patch).length) updateRow('exercises', targetId, patch, true)

  if (!source.archived) updateRow('exercises', sourceId, { archived: true }, true)

  lastMerge = {
    sourceId,
    targetId,
    sourceName: source.name,
    logIds,
    prevTarget: { name: target.name, notes: target.notes, primary_muscle_id: target.primary_muscle_id },
    sourceWasArchived: source.archived,
  }
  return lastMerge
}

export function undoMerge(m: MergeRecord) {
  for (const id of m.logIds) updateRow('logs', id, { exercise_id: m.sourceId }, true)
  updateRow('exercises', m.targetId, m.prevTarget, true)
  updateRow('exercises', m.sourceId, { archived: m.sourceWasArchived }, true)
  if (lastMerge === m) lastMerge = null
}

// Clears the primary muscle on every exercise (hidden ones too). Returns what it cleared, for undo.
export function resetPrimaryMuscles(): { id: string; muscle: string }[] {
  const cleared = getData()!
    .exercises.filter((e) => e.primary_muscle_id)
    .map((e) => ({ id: e.id, muscle: e.primary_muscle_id! }))
  for (const c of cleared) updateRow('exercises', c.id, { primary_muscle_id: null }, true)
  return cleared
}

export function restorePrimaryMuscles(cleared: { id: string; muscle: string }[]) {
  for (const c of cleared) updateRow('exercises', c.id, { primary_muscle_id: c.muscle }, true)
}

// ---------- body weight ----------
// One reading per day: saving again for the same date replaces it.
export function saveWeight(date: string, weight: number, unit: Unit) {
  const existing = getData()!.weights.find((w) => w.date === date)
  if (existing) updateRow('weights', existing.id, { weight, unit }, true)
  else insertRow('weights', { id: uuid(), date, weight, unit, note: null })
}

export const deleteWeight = (id: string) => deleteRow('weights', id)
