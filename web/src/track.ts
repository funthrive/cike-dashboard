export type TrackPoint = { lat: number; lng: number; acc: number | null; ts: number; breakBefore?: boolean };
export type TrackStay = {
  lat: number;
  lng: number;
  radius: number;
  durationMs: number;
  visits: { start: number; end: number }[];
};
export type Track = {
  deviceName: string;
  total?: number;
  filtered?: number;
  segments?: number;
  quality?: 'route' | 'single' | 'poor';
  decimated?: boolean;
  points: TrackPoint[];
  stays?: TrackStay[];
};

export const distM = (a: Pick<TrackPoint, 'lat' | 'lng'>, b: Pick<TrackPoint, 'lat' | 'lng'>) => {
  const r = Math.PI / 180;
  const dy = (b.lat - a.lat) * r;
  const dx = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return Math.hypot(dy, dx) * 6_371_000;
};

export function trustedRuns(points: TrackPoint[]): TrackPoint[][] {
  const runs: TrackPoint[][] = [];
  let run: TrackPoint[] = [];
  for (const p of points) {
    const prev = run[run.length - 1];
    const dt = prev ? p.ts - prev.ts : 0;
    const speed = prev && dt > 0 ? distM(prev, p) / (dt / 1000) : 0;
    // 抽稀后的时间差不能再次被当作定位断档；旧响应缺少标记时保留原有兜底。
    if (run.length && (p.breakBefore || dt <= 0 || (p.breakBefore == null && (dt > 3 * 60_000 || speed > 45)))) {
      runs.push(run);
      run = [];
    }
    run.push(p);
  }
  if (run.length) runs.push(run);
  return runs;
}
