/** Local-only motion test log (localStorage). Nothing is uploaded. */
const KEY = 'crease.motionLog';
const MAX = 3000;
export type LogEntry = { t: number; type: 'swing' | 'status' | 'summary' | 'note' | 'pose'; [k: string]: unknown };
/** Opt-in (consented) landmark recording for debugging. Landmarks only, never video; stays on this device. */
export const recording = { on: false };
let cache: LogEntry[] | null = null;
function load(): LogEntry[] {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) ?? '[]') as LogEntry[]; } catch { cache = []; }
  return cache;
}
export function logEvent(e: Omit<LogEntry, 't'>) {
  const l = load(); l.push({ t: Date.now(), ...e } as LogEntry);
  if (l.length > MAX) l.splice(0, l.length - MAX);
  try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage full: keep in memory */ }
}
export const getLog = () => load();
export function clearLog() { cache = []; try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
export function downloadLog(meta: Record<string, unknown>) {
  const blob = new Blob([JSON.stringify({ meta: { ua: navigator.userAgent, screen: `${innerWidth}x${innerHeight}`, saved: new Date().toISOString(), ...meta }, entries: load() }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `crease-motion-log-${Date.now()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
