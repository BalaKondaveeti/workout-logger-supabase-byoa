import { PencilIcon } from './Icons'

// Header control for a past day: a pencil to start editing, "Done" to lock it again.
export function LockToggle({ locked, onUnlock, onLock }: { locked: boolean; onUnlock: () => void; onLock: () => void }) {
  return locked ? (
    <button type="button" className="icon-btn lock-toggle" aria-label="Edit this day" onClick={onUnlock}>
      <PencilIcon />
    </button>
  ) : (
    <button type="button" className="btn btn-sm lock-toggle" onClick={onLock}>
      Done editing
    </button>
  )
}
