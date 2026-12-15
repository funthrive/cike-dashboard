import { copy } from './../translations';
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { fmtClock, fmtDur } from '../api';
import { distM, trustedRuns } from '../track';
import type { Track, TrackPoint, TrackStay } from '../track';
export type { Track } from '../track';

function stayText(stay: TrackStay, full = false) {
  const visits = full ? stay.visits : stay.visits.slice(0, 4);
  const title = stay.visits.length > 1 ? copy("停留 {0} 次 · 合计{1}", [stay.visits.length, fmtDur(stay.durationMs)]) : '';
  const periods = visits.map((v) => copy("{0}–{1} · 停留{2}", [fmtClock(v.start), fmtClock(v.end), fmtDur(v.end - v.start)]));
  const more =
    !full && stay.visits.length > visits.length ? copy("另有 {0} 次，点击查看", [stay.visits.length - visits.length]) : '';
  return [title, ...periods, more].filter(Boolean).join('<br>');
}

export default function TrackMap({ track }: { track: Track }) {
  const divRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!divRef.current || track.points.length === 0) return;
    const compact = window.matchMedia('(max-width: 600px)').matches;
    const map = L.map(divRef.current, {
      zoomControl: true,
      attributionControl: false,
      scrollWheelZoom: false,
      preferCanvas: true,
      zoomAnimation: !compact,
      fadeAnimation: !compact,
      markerZoomAnimation: !compact,
    });
    // Self-hosted base layer: no remote tile or coordinate requests.
    const pts = track.points;
    const runs = trustedRuns(pts);
    const stays = track.stays ?? [];
    const all: L.LatLngExpression[] = [];
    runs.forEach((run) => {
      const first = run[0];
      const last = run[run.length - 1];
      if (run.length >= 2) {
        const latlngs = run.map((p) => [p.lat, p.lng] as L.LatLngTuple);
        L.polyline(latlngs, { color: '#fff', weight: 7, opacity: 0.82, smoothFactor: 1.2 }).addTo(map);
        L.polyline(latlngs, { color: '#3370ff', weight: 4, opacity: 0.92, smoothFactor: 1.2 })
          .addTo(map)
          .bindTooltip(copy("{0}–{1} · 连续轨迹", [fmtClock(first.ts), fmtClock(last.ts)]));
      } else {
        L.circleMarker([first.lat, first.lng], {
          radius: 3,
          color: '#667085',
          weight: 1,
          fillOpacity: 0.65,
        }).addTo(map);
      }
      run.forEach((p) => all.push([p.lat, p.lng]));
    });

    // 每次停留先在原始记录中识别，同地的多次停留共用一圈，时段和时长分别列出。
    stays.forEach((stay) => {
      const tooltip = stayText(stay);
      const popup = stayText(stay, true);
      L.circle([stay.lat, stay.lng], {
        radius: stay.radius,
        color: '#3370ff',
        weight: 2,
        fillColor: '#3370ff',
        fillOpacity: 0.1,
      })
        .addTo(map)
        .bindTooltip(tooltip)
        .bindPopup(popup, { maxHeight: 180, maxWidth: 300 });
      L.circleMarker([stay.lat, stay.lng], {
        radius: 4,
        color: '#fff',
        weight: 2,
        fillColor: '#3370ff',
        fillOpacity: 1,
      })
        .addTo(map)
        .bindTooltip(tooltip)
        .bindPopup(popup, { maxHeight: 180, maxWidth: 300 });
    });

    if (pts.length >= 2) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      const sameEndpoint = distM(first, last) <= 8;
      const endpoint = (p: TrackPoint, text: string, color: string, fillColor: string) => {
        const stay = stays.find((s) => distM(p, s) < 2);
        const marker = L.circleMarker([p.lat, p.lng], {
          radius: 5,
          color,
          weight: 2,
          fillColor,
          fillOpacity: 1,
        }).addTo(map);
        marker.bindTooltip(text + (stay ? '<br>' + stayText(stay) : ''));
        if (stay) marker.bindPopup(text + '<br>' + stayText(stay, true), { maxHeight: 180, maxWidth: 300 });
      };
      if (!sameEndpoint) endpoint(first, copy("开始 · {0}", [fmtClock(first.ts)]), '#fff', '#1a7f4b');
      endpoint(
        last,
        sameEndpoint
          ? copy("开始 · {0} · 结束 · {1}", [fmtClock(first.ts), fmtClock(last.ts)])
          : copy("结束 · {0}", [fmtClock(last.ts)]),
        sameEndpoint ? '#1a7f4b' : '#fff',
        '#3370ff'
      );
    }

    map.fitBounds(L.latLngBounds(all), { padding: compact ? [14, 14] : [24, 24], maxZoom: 16 });
    mapRef.current = map;
    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    resize.observe(divRef.current);
    return () => {
      resize.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, [track]);

  const ignored = track.filtered ?? Math.max(0, (track.total ?? track.points.length) - track.points.length);
  const meta = [
    track.points.length ? copy("{0} 个展示点", [track.points.length]) : null,
    ignored ? copy("过滤 {0} 点", [ignored]) : null,
    track.segments && track.segments > 1 ? copy("{0} 段连续轨迹", [track.segments]) : null,
    track.stays?.length ? copy("{0} 处停留", [track.stays.length]) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="card loc-card track-card">
      <div className="section-head">
        <h2>
          {copy("当日轨迹")} <small>{track.deviceName}</small>
        </h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {meta}
        </span>
      </div>
      {track.points.length ? <div ref={divRef} className="loc-map tall" /> : null}
      {!!track.stays?.length && (
        <div className="stay-buttons">
          {track.stays.map((stay, i) => (
            <button className="pick" key={i} onClick={() => mapRef.current?.setView([stay.lat, stay.lng], 16)}>
              {fmtClock(stay.visits[0].start)} · {fmtDur(stay.durationMs)}
            </button>
          ))}
        </div>
      )}
      {track.points.length ? (
        <div className="track-note">
          <span>
            <i className="track-key route" />
            {copy("连续轨迹")}
          </span>
          <span>
            <i className="track-key stay" />
            {copy("停留")}
          </span>
          <span>{copy("断档处不连线 · 地图 © 高德")}</span>
        </div>
      ) : (
        <div className="track-empty">
          <b>{copy("这天的定位精度不足，已不画路线")}</b>
          <span>{copy("与其把漂移点乱连起来，不如明确留空。")}</span>
        </div>
      )}
    </div>
  );
}
