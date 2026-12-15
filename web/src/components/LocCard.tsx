import { copy } from './../translations';
import { memo, useEffect, useRef } from 'react';
import L from 'leaflet';
import { Icon } from './Icon';
import 'leaflet/dist/leaflet.css';

export type LocInfo = {
  lat: number;
  lng: number;
  acc: number | null;
  spd?: number | null;
  datum: string;
  ts: number;
  age?: number | null;
  deviceName: string;
};

function agoText(ts: number): string {
  const m = Math.round((Date.now() - ts) / 60_000);
  if (m < 1) return copy("刚刚");
  if (m < 60) return copy("{0} 分钟前", [m]);
  return copy("{0} 小时前", [Math.round(m / 60)]);
}

// 状态页位置卡：含 Leaflet，按需加载（React.lazy），首屏主包不背地图库
const LocCard = memo(
  function LocCard({ loc }: { loc: LocInfo; clockMinute: number }) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const followRef = useRef(true);
    const dotRef = useRef<L.CircleMarker | null>(null);
    const areaRef = useRef<L.Circle | null>(null);
    const acc = loc.acc != null && loc.acc >= 0 ? copy("· 精度约 {0} 米", [Math.round(loc.acc)]) : '';
    const stale = Date.now() - loc.ts > 60 * 60_000; // 一小时前的速度不再叫「正在移动」
    const moving = Date.now() - loc.ts < 120000 && loc.spd != null && loc.spd >= 0.5;
    const speedTxt = moving ? copy("· 正在移动，约 {0} km/h", [Math.round(loc.spd! * 3.6)]) : '';
    const weak = loc.acc != null && loc.acc > 100;
    const staleTxt = stale ? (" " + copy("· 较久前的位置，非实时")) : '';

    useEffect(() => {
      if (!divRef.current || mapRef.current) return;
      const map = L.map(divRef.current, { zoomControl: true, attributionControl: false, scrollWheelZoom: false });
      // No outside map provider is configured by default.
      map.setView([loc.lat, loc.lng], 15);
      mapRef.current = map;
      map.on('dragstart', () => {
        followRef.current = false;
      });
      const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
      resize.observe(divRef.current);
      return () => {
        resize.disconnect();
        map.remove();
        mapRef.current = null;
        dotRef.current = null;
        areaRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const ll: L.LatLngExpression = [loc.lat, loc.lng];
      const positionChanged = !dotRef.current || !dotRef.current.getLatLng().equals(ll);
      if (dotRef.current) {
        if (positionChanged) dotRef.current.setLatLng(ll);
      } else {
        dotRef.current = L.circleMarker(ll, {
          radius: 7,
          color: '#3370ff',
          weight: 2,
          fillColor: '#3370ff',
          fillOpacity: 0.8,
        }).addTo(map);
      }
      if (loc.acc != null && loc.acc > 0) {
        if (areaRef.current) {
          if (positionChanged) areaRef.current.setLatLng(ll);
          if (areaRef.current.getRadius() !== loc.acc) areaRef.current.setRadius(loc.acc);
        } else {
          areaRef.current = L.circle(ll, {
            radius: loc.acc,
            color: '#3370ff',
            weight: 1,
            fillOpacity: 0.08,
          }).addTo(map);
        }
      } else {
        areaRef.current?.remove();
        areaRef.current = null;
      }
      if (positionChanged && followRef.current) map.setView(ll, map.getZoom());
    }, [loc.lat, loc.lng, loc.acc]);

    return (
      <div className="card loc-card">
        <div className="section-head">
          <h2>{copy("最近位置")}</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            {agoText(loc.ts)}{copy("更新")}
          </span>
        </div>
        <div className="map-frame">
          <div ref={divRef} className="loc-map" />
          <button
            className="icon-btn recenter"
            aria-label={copy("回到设备位置")}
            onClick={() => {
              followRef.current = true;
              mapRef.current?.setView([loc.lat, loc.lng], 15);
            }}
          >
            <Icon name="pin" />
          </button>
        </div>
        <div className="loc-sub">
          {copy("来自")} {loc.deviceName}
          {acc}
          {speedTxt}
          {staleTxt}
          {weak ? (" " + copy("· 定位精度较低")) : ''}
        </div>
        <div className="loc-actions">
          <a
            className="loc-link"
            href={`https://uri.amap.com/marker?position=${loc.lng},${loc.lat}`}
            target="_blank"
            rel="noreferrer"
          >
            {copy("在高德地图打开")} <Icon name="link" size={14} />
          </a>
          <span className="muted" style={{ fontSize: 11 }}>
            {copy("地图 © 高德")}
          </span>
        </div>
      </div>
    );
  },
  (a, b) =>
    a.clockMinute === b.clockMinute &&
    a.loc.lat === b.loc.lat &&
    a.loc.lng === b.loc.lng &&
    a.loc.acc === b.loc.acc &&
    a.loc.spd === b.loc.spd &&
    a.loc.ts === b.loc.ts &&
    a.loc.deviceName === b.loc.deviceName &&
    (a.loc.age != null && a.loc.age > 60 * 60_000) === (b.loc.age != null && b.loc.age > 60 * 60_000)
);

export default LocCard;
