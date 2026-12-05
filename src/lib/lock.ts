import { useState } from 'react'
import { isLiveSession, today } from './dates'

// Past days open view-only so nothing changes by an accidental tap. The pencil unlocks a day
// for the rest of this visit (kept here so the day's exercise screens stay unlocked too).
const unlocked = new Set<string>()

export const isPastDay = (date: string) => date < today() && !isLiveSession(date)

export function useDayLock(date: string) {
  const [, rerender] = useState(0)
  const past = isPastDay(date)
  return {
    past,
    locked: past && !unlocked.has(date),
    unlock: () => (unlocked.add(date), rerender((n) => n + 1)),
    lock: () => (unlocked.delete(date), rerender((n) => n + 1)),
  }
}
