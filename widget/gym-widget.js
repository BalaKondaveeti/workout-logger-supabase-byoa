// Gym home screen widget for Scriptable (https://scriptable.app, free on the App Store).
//
// Shows your days since the last gym visit, your splits and the activity calendar, read
// straight from the same Supabase account as the gym app. Setup steps are in widget/README.md.
//
// Widget sizes:
//   small  -> days since your last workout
//   medium -> days since + your splits
//   large  -> days since + splits + activity calendar
//   lock screen (circular / rectangular / inline) -> days since
// Long-press the widget > Edit Widget > Parameter to pick a view yourself:
//   status | splits | calendar
//
// Sign-in: the first time you run the script inside Scriptable it asks for the app's email
// and password and keeps them in the iOS Keychain on this phone only. To sign out, run the
// script inside Scriptable and choose "Sign out".

const SUPABASE_URL = 'https://yxwqmwvelpjwwlvrpvki.supabase.co'
const SUPABASE_KEY = 'sb_publishable_UJ46Ykxu0xhh4E3T_czhDg_E-Fx3hyu' // public by design
const APP_URL = 'https://balakondaveeti.github.io/workout-logger-supabase-byoa/'
const KC = 'gym-widget.' // Keychain key prefix
const SPLIT_LATE_DAYS = 4 // same as Home: a split goes red after this many days

// colours (same as the app)
const C = {
  ok: new Color('#127a41'),
  warn: new Color('#a85e00'),
  alert: new Color('#c2282b'),
  white: Color.white(),
  whiteSoft: new Color('#ffffff', 0.82),
  bg: Color.dynamic(new Color('#ffffff'), new Color('#161618')),
  text: Color.dynamic(new Color('#15171c'), new Color('#f4f4f6')),
  muted: Color.dynamic(new Color('#6a6f7a'), new Color('#9b9ba4')),
  red: Color.dynamic(new Color('#d92d2d'), new Color('#ff5a52')),
}
const NUM_FONT = (size) => new Font('AvenirNextCondensed-Bold', size)

// ---------- dates (local time, yyyy-mm-dd) ----------

const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const addDays = (s, n) => {
  const d = parse(s)
  d.setDate(d.getDate() + n)
  return iso(d)
}
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000)
const shortDate = (s) => parse(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// ---------- sign-in ----------

const kcGet = (k) => (Keychain.contains(KC + k) ? Keychain.get(KC + k) : null)
const kcSet = (k, v) => Keychain.set(KC + k, v)
const kcClear = () => ['email', 'password', 'refresh', 'access', 'expires'].forEach((k) => Keychain.contains(KC + k) && Keychain.remove(KC + k))

async function tokenRequest(grant, body) {
  const r = new Request(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`)
  r.method = 'POST'
  r.headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }
  r.body = JSON.stringify(body)
  const json = await r.loadJSON()
  if (r.response.statusCode !== 200 || !json.access_token) return null
  kcSet('access', json.access_token)
  kcSet('refresh', json.refresh_token)
  kcSet('expires', String(Date.now() + (json.expires_in - 60) * 1000))
  return json.access_token
}

async function accessToken() {
  const access = kcGet('access')
  if (access && Number(kcGet('expires')) > Date.now()) return access
  const refresh = kcGet('refresh')
  if (refresh) {
    const t = await tokenRequest('refresh_token', { refresh_token: refresh })
    if (t) return t
  }
  const email = kcGet('email')
  const password = kcGet('password')
  if (email && password) return tokenRequest('password', { email, password })
  return null
}

async function askToSignIn() {
  const a = new Alert()
  a.title = 'Sign in to Gym'
  a.message = 'Same email and password as the gym app. They stay in this phone’s Keychain.'
  a.addTextField('Email')
  a.addSecureTextField('Password')
  a.addAction('Sign in')
  a.addCancelAction('Cancel')
  if ((await a.presentAlert()) === -1) return false
  const email = a.textFieldValue(0).trim()
  const password = a.textFieldValue(1)
  kcClear()
  const t = await tokenRequest('password', { email, password })
  if (!t) {
    const e = new Alert()
    e.title = 'Couldn’t sign in'
    e.message = 'Check the email and password and run the script again.'
    e.addAction('OK')
    await e.presentAlert()
    return false
  }
  kcSet('email', email)
  kcSet('password', password)
  return true
}

// ---------- data ----------

async function get(path, token) {
  const r = new Request(`${SUPABASE_URL}/rest/v1/${path}`)
  r.headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }
  const json = await r.loadJSON()
  if (r.response.statusCode >= 400) {
    // the splits table is optional: a missing table just means no splits
    if (path.startsWith('gym_day_types')) return []
    throw new Error(json.message || `HTTP ${r.response.statusCode}`)
  }
  return json
}

const cacheFile = () => {
  const fm = FileManager.local()
  return [fm, fm.joinPath(fm.documentsDirectory(), 'gym-widget-cache.json')]
}

async function load() {
  const token = await accessToken()
  if (!token) return { signedOut: true }
  const now = iso(new Date())
  const calStart = addDays(now, -7 * 26)
  try {
    const [days, types, recent] = await Promise.all([
      get('gym_days?select=*&order=date.desc', token),
      get('gym_day_types?select=id,name,color,archived', token),
      get(`gym_days?select=date,deleted_at,gym_logs(gym_sets(id))&date=gte.${calStart}`, token),
    ])
    const data = { days, types, recent, fetched: Date.now() }
    const [fm, path] = cacheFile()
    fm.writeString(path, JSON.stringify(data))
    return data
  } catch (e) {
    const [fm, path] = cacheFile()
    if (fm.fileExists(path)) return { ...JSON.parse(fm.readString(path)), stale: true }
    throw e
  }
}

function summarise(data) {
  const now = iso(new Date())
  const days = data.days.filter((d) => !d.deleted_at && d.date <= now)
  const visits = [...new Set(days.map((d) => d.date))].sort().reverse()
  const last = visits[0] ?? null
  const since = last ? daysBetween(last, now) : null
  const level = since === null || since <= 1 ? 'ok' : since <= 3 ? 'warn' : 'alert'
  const visits7 = visits.filter((d) => d >= addDays(now, -6)).length
  const visits30 = visits.filter((d) => d >= addDays(now, -29)).length

  const splitIds = (d) => (d.type_ids && d.type_ids.length ? d.type_ids : d.type_id ? [d.type_id] : [])
  const splits = data.types
    .filter((t) => !t.archived)
    .map((t) => {
      const dates = [...new Set(days.filter((d) => splitIds(d).includes(t.id)).map((d) => d.date))].sort()
      const l = dates[dates.length - 1]
      const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d))
      return {
        name: t.name,
        color: t.color,
        last: l ?? null,
        since: l ? daysBetween(l, now) : null,
        avgGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
      }
    })
    .sort((a, b) => (b.since ?? Infinity) - (a.since ?? Infinity) || a.name.localeCompare(b.name))

  const sets = new Map()
  for (const d of data.recent) {
    if (d.deleted_at) continue
    const n = (d.gym_logs || []).reduce((a, l) => a + (l.gym_sets || []).length, 0)
    sets.set(d.date, (sets.get(d.date) ?? 0) + n)
  }
  return { now, last, since, level, visits7, visits30, splits, sets, stale: data.stale, fetched: data.fetched }
}

// ---------- drawing ----------

const statusColor = (s) => C[s.level]

function headline(s) {
  if (s.since === null) return 'No workouts yet'
  if (s.since === 0) return 'Worked out today'
  return `day${s.since === 1 ? '' : 's'} since your last workout`
}

function text(stack, str, font, color, lines = 1) {
  const t = stack.addText(str)
  t.font = font
  t.textColor = color
  t.lineLimit = lines
  t.minimumScaleFactor = 0.7
  return t
}

// days since, as a number or a tick
function addBigNumber(stack, s, size) {
  if (s.since === 0) {
    const img = stack.addImage(SFSymbol.named('checkmark.circle.fill').image)
    img.imageSize = new Size(size * 0.8, size * 0.8)
    img.tintColor = C.white
  } else {
    text(stack, s.since === null ? '–' : String(s.since), NUM_FONT(size), C.white)
  }
}

function addStatusBlock(parent, s, { compact = false } = {}) {
  const box = parent.addStack()
  box.layoutVertically()
  box.backgroundColor = statusColor(s)
  box.cornerRadius = 16
  box.setPadding(12, 12, 12, 12)
  addBigNumber(box, s, compact ? 36 : 46)
  box.addSpacer(4)
  text(box, headline(s), Font.semiboldSystemFont(13), C.white, 2)
  box.addSpacer(null)
  text(box, `${s.visits7} in 7 days, ${s.visits30} in 30`, Font.mediumSystemFont(11), C.whiteSoft)
  return box
}

function addStatusStrip(parent, s) {
  const row = parent.addStack()
  row.layoutHorizontally()
  row.centerAlignContent()
  row.backgroundColor = statusColor(s)
  row.cornerRadius = 16
  row.setPadding(10, 14, 10, 14)
  addBigNumber(row, s, 40)
  row.addSpacer(12)
  const col = row.addStack()
  col.layoutVertically()
  text(col, headline(s), Font.semiboldSystemFont(15), C.white)
  const sub = s.since ? `Last on ${shortDate(s.last)}. ` : ''
  text(col, `${sub}${s.visits7} visits in 7 days, ${s.visits30} in 30`, Font.mediumSystemFont(12), C.whiteSoft)
  row.addSpacer(null)
}

function splitValue(r) {
  return r.since === null ? '—' : r.since === 0 ? 'Today' : `${r.since}d`
}

function addSplitRow(parent, r, { showSub = true } = {}) {
  const row = parent.addStack()
  row.layoutHorizontally()
  row.centerAlignContent()
  const dot = row.addStack()
  dot.size = new Size(8, 8)
  dot.cornerRadius = 4
  dot.backgroundColor = new Color(r.color || '#888888')
  row.addSpacer(6)
  const col = row.addStack()
  col.layoutVertically()
  text(col, r.name, Font.semiboldSystemFont(14), C.text)
  if (showSub && r.last) {
    const every = r.avgGap !== null ? `, every ${Math.round(r.avgGap * 10) / 10}d` : ''
    text(col, `${r.since === 0 ? 'Today' : shortDate(r.last)}${every}`, Font.systemFont(11), C.muted)
  }
  row.addSpacer(null)
  const late = r.since !== null && r.since > SPLIT_LATE_DAYS
  text(row, splitValue(r), NUM_FONT(r.since === 0 ? 17 : 24), late ? C.red : C.text)
}

function addSplitList(parent, s, max, opts) {
  const list = parent.addStack()
  list.layoutVertically()
  if (!s.splits.length) {
    text(list, 'No splits yet', Font.systemFont(13), C.muted)
    return list
  }
  s.splits.slice(0, max).forEach((r, i) => {
    if (i) list.addSpacer(opts?.gap ?? 6)
    addSplitRow(list, r, opts)
  })
  return list
}

// two columns of splits for the large widget
function addSplitGrid(parent, s, max) {
  const rows = s.splits.slice(0, max)
  const grid = parent.addStack()
  grid.layoutVertically()
  for (let i = 0; i < rows.length; i += 2) {
    if (i) grid.addSpacer(8)
    const line = grid.addStack()
    line.layoutHorizontally()
    for (const r of rows.slice(i, i + 2)) {
      const cell = line.addStack()
      cell.layoutVertically()
      cell.size = new Size(140, 0)
      addSplitRow(cell, r)
      line.addSpacer(12)
    }
  }
  if (!rows.length) text(grid, 'No splits yet', Font.systemFont(13), C.muted)
  return grid
}

// Activity calendar: weeks as columns, Monday on top, like the app. Drawn as an image, so the
// colours are ones that read on both light and dark widgets.
function calendarImage(s, width, height, { months = true } = {}) {
  const red = s.level === 'alert' && s.since > 5
  const base = red ? '#d92d2d' : '#22a75a'
  const empty = new Color('#8e8e93', 0.22)
  const shades = [0.32, 0.55, 0.78, 1].map((a) => new Color(base, a))
  const gap = 3
  const top = months ? 14 : 0
  const cell = Math.floor((height - top - gap * 6) / 7)
  const weeks = Math.floor((width + gap) / (cell + gap))
  const dc = new DrawContext()
  dc.size = new Size(weeks * (cell + gap) - gap, height)
  dc.opaque = false
  dc.respectScreenScale = true

  // the column for this week ends on Sunday
  const todayDow = (parse(s.now).getDay() + 6) % 7 // Monday = 0
  const firstMonday = addDays(s.now, -todayDow - 7 * (weeks - 1))
  let max = 0
  for (const v of s.sets.values()) max = Math.max(max, v)
  const level = (v) => (v <= 0 || !max ? 0 : Math.max(1, Math.ceil((4 * v) / max)))

  dc.setFont(Font.mediumSystemFont(10))
  dc.setTextColor(new Color('#8e8e93'))
  let lastLabel = -Infinity
  for (let w = 0; w < weeks; w++) {
    const monday = addDays(firstMonday, w * 7)
    // name a month over the week that holds its 1st, if there's room
    const first = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i)).find((d) => d.endsWith('-01'))
    const x = w * (cell + gap)
    if (months && first && x - lastLabel >= 26 && x + 22 <= weeks * (cell + gap)) {
      dc.drawText(parse(first).toLocaleDateString(undefined, { month: 'short' }), new Point(x, 0))
      lastLabel = x
    }
    for (let d = 0; d < 7; d++) {
      const date = addDays(monday, d)
      if (date > s.now) continue
      const lv = level(s.sets.get(date) ?? 0)
      const p = new Path()
      p.addRoundedRect(new Rect(w * (cell + gap), top + d * (cell + gap), cell, cell), 2.5, 2.5)
      dc.addPath(p)
      dc.setFillColor(lv ? shades[lv - 1] : empty)
      dc.fillPath()
      if (date === s.now) {
        const ring = new Path()
        ring.addRoundedRect(new Rect(w * (cell + gap) + 0.75, top + d * (cell + gap) + 0.75, cell - 1.5, cell - 1.5), 2.5, 2.5)
        dc.addPath(ring)
        dc.setStrokeColor(new Color('#8e8e93'))
        dc.setLineWidth(1.5)
        dc.strokePath()
      }
    }
  }
  return dc.getImage()
}

function addCalendar(parent, s, width, height, opts) {
  const img = parent.addImage(calendarImage(s, width, height, opts))
  img.imageSize = new Size(width, height)
  return img
}

function addFooter(w, s) {
  if (!s.stale) return
  const t = w.addText(`Offline, last updated ${new Date(s.fetched).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`)
  t.font = Font.systemFont(9)
  t.textColor = C.muted
}

// ---------- widgets ----------

function build(s, family, view) {
  const w = new ListWidget()
  w.url = APP_URL
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000)

  if (family.startsWith('accessory')) {
    w.addAccessoryWidgetBackground = family === 'accessoryCircular'
    if (family === 'accessoryInline') {
      w.addText(s.since === null ? 'No workouts yet' : s.since === 0 ? 'Worked out today' : `${s.since}d since the gym`)
    } else if (family === 'accessoryCircular') {
      const t = w.addText(s.since === null ? '–' : s.since === 0 ? '✓' : String(s.since))
      t.font = NUM_FONT(26)
      t.centerAlignText()
      const l = w.addText('days')
      l.font = Font.systemFont(10)
      l.centerAlignText()
    } else {
      const t = w.addText(s.since === null ? 'No workouts yet' : s.since === 0 ? 'Worked out today' : `${s.since} day${s.since === 1 ? '' : 's'} since the gym`)
      t.font = Font.semiboldSystemFont(14)
      const l = w.addText(`${s.visits7} in 7 days, ${s.visits30} in 30`)
      l.font = Font.systemFont(12)
    }
    return w
  }

  const v = view || { small: 'status', medium: 'splits', large: 'all' }[family] || 'status'

  if (family === 'small') {
    if (v === 'status') {
      w.backgroundColor = statusColor(s)
      w.setPadding(14, 14, 14, 14)
      addBigNumber(w, s, 50)
      w.addSpacer(2)
      text(w, headline(s), Font.semiboldSystemFont(14), C.white, 2)
      w.addSpacer(null)
      text(w, `${s.visits7} in 7 days, ${s.visits30} in 30`, Font.mediumSystemFont(11), C.whiteSoft)
    } else if (v === 'splits') {
      w.backgroundColor = C.bg
      w.setPadding(12, 12, 12, 12)
      addSplitList(w, s, 4, { showSub: false, gap: 8 })
      w.addSpacer(null)
    } else {
      w.backgroundColor = C.bg
      w.setPadding(12, 12, 12, 12)
      const line = s.since === null ? 'No workouts yet' : s.since === 0 ? 'Worked out today' : `${s.since}d since last workout`
      text(w, line, Font.semiboldSystemFont(12), C.text)
      w.addSpacer(6)
      addCalendar(w, s, 130, 110, { months: false })
    }
    addFooter(w, s)
    return w
  }

  w.backgroundColor = C.bg
  if (family === 'medium') {
    w.setPadding(10, 10, 10, 14)
    const row = w.addStack()
    row.layoutHorizontally()
    const left = addStatusBlock(row, s, { compact: true })
    left.size = new Size(126, 0)
    row.addSpacer(14)
    const right = row.addStack()
    right.layoutVertically()
    if (v === 'calendar') {
      right.addSpacer(null)
      addCalendar(right, s, 180, 130)
      right.addSpacer(null)
    } else {
      right.addSpacer(2)
      addSplitList(right, s, 4, { showSub: s.splits.length <= 3 })
      right.addSpacer(null)
    }
    addFooter(w, s)
    return w
  }

  // large
  w.setPadding(14, 14, 14, 14)
  addStatusStrip(w, s)
  if (v !== 'calendar') {
    w.addSpacer(14)
    text(w, 'Splits', Font.boldSystemFont(15), C.text)
    w.addSpacer(8)
    addSplitGrid(w, s, 6)
  }
  if (v !== 'splits') {
    w.addSpacer(null)
    addCalendar(w, s, 300, v === 'calendar' ? 230 : 118)
  }
  w.addSpacer(null)
  addFooter(w, s)
  return w
}

function message(str) {
  const w = new ListWidget()
  w.backgroundColor = C.bg
  w.url = APP_URL
  const t = w.addText(str)
  t.font = Font.mediumSystemFont(13)
  t.textColor = C.text
  return w
}

// ---------- main ----------

async function main() {
  const family = config.widgetFamily || 'medium'
  const view = (args.widgetParameter || '').trim().toLowerCase() || null

  if (config.runsInApp) {
    if (!kcGet('email')) {
      if (!(await askToSignIn())) return
    } else {
      const a = new Alert()
      a.title = 'Gym widget'
      a.message = `Signed in as ${kcGet('email')}`
      ;['Preview small', 'Preview medium', 'Preview large'].forEach((x) => a.addAction(x))
      a.addDestructiveAction('Sign out')
      a.addCancelAction('Close')
      const i = await a.presentSheet()
      if (i === 3) {
        kcClear()
        return
      }
      if (i < 0) return
      const data = await load()
      if (data.signedOut) return
      const w = build(summarise(data), ['small', 'medium', 'large'][i], null)
      await [() => w.presentSmall(), () => w.presentMedium(), () => w.presentLarge()][i]()
      return
    }
  }

  let w
  try {
    const data = await load()
    w = data.signedOut ? message('Open this script in Scriptable once to sign in.') : build(summarise(data), family, view)
  } catch (e) {
    w = message(`Couldn’t load your gym data.\n${e.message}`)
  }
  if (config.runsInWidget) Script.setWidget(w)
  else await w.presentMedium()
}

await main()
Script.complete()
