import { db, getSettings } from './db.js';

export function startRetention() {
  const run = () => {
    const days = getSettings().retention_days;
    if (!days) return;
    const cutoff = Date.now() - days * 86_400_000;
    db.prepare('DELETE FROM events WHERE ts < ?').run(cutoff);
    db.prepare('DELETE FROM heartbeats WHERE ts < ?').run(cutoff);
    db.prepare('DELETE FROM notifies WHERE ts < ?').run(cutoff);
    db.prepare('DELETE FROM location_track WHERE ts < ?').run(cutoff);
  };
  run();
  setInterval(run, 6 * 3_600_000).unref();
}
