import { memo, type CSSProperties } from 'react';
import type { SceneWeather } from './sceneWeather';
import './WeatherScene.css';

const cloudFill = 'M234 86q31-22 70-14 29-25 86-13 33-19 82-6 59-18 97 6 58-9 91 14H234Z' +
  'M342 113q56-16 84-9 55-18 114-5 74-14 132 10v8H342Z';
const cloudEdge = 'M264 88q45-11 104-9M417 73q77-9 143 2M423 114q84-7 152-6M552 58q56-6 124 3';
// Repeat each field along its fall vector, with copies beyond both SVG edges.
// At the loop cut an identical streak takes each streak's place; only overscan
// copies enter or leave. Different phases and speeds need only three paths.
const rain = [
  { x: -24, y: 96, count: 8, dx: -3, dy: 11, width: 1.25, opacity: .46 },
  { x: -19, y: 78, count: 6, dx: -2.5, dy: 9, width: 1.05, opacity: .36 },
  { x: -31, y: 116, count: 13, dx: -4, dy: 15, width: 1.55, opacity: .50 },
].map(({ x, y, count, dx, dy, width, opacity }, field) => ({
  x, y, width, opacity,
  path: Array.from({ length: 8 }, (_, tile) =>
    Array.from({ length: count }, (_, i) => {
      const baseX = Math.round(-45 + (i + .5) * 780 / count) +
        ((i * 137 + field * 61) % 67) - 33;
      const baseY = (i * 41 + field * 31) % y;
      return `M${baseX + (tile - 3) * x} ${baseY + (tile - 3) * y}l${dx} ${dy}`;
    }).join('')
  ).join(''),
}));
// Each layer is one periodic field. Overscan and a complete sway cycle keep
// every in-frame flake in the same place either side of the loop boundary.
const snow = [11, 16].map((count, layer) =>
  Array.from({ length: 6 }, (_, tile) =>
    Array.from({ length: count }, (_, i) => {
      const x = 148 + (i * 127 + i * i * 17 + 53 * layer) % 520;
      const y = (i * 41 + 13 * layer + i * i * 7) % 96 + (tile - 2) * 96;
      return 'M' + x + ' ' + y + 'h.12';
    }).join('')
  ).join('')
);

export const WeatherSceneLayers = memo(function WeatherSceneLayers({
  weather, id, daylight,
}: { weather: SceneWeather; id: string; daylight: number }) {
  if (!weather.cloud && !weather.rain && !weather.snow && !weather.mist && !weather.haze) return null;
  const mist = id + '-weather-mist';
  const haze = id + '-weather-haze';
  const heavy = weather.rain >= .6 || weather.snow >= .6;
  return (
    <g className="scenery-weather" aria-hidden="true">
      <defs>
        {weather.mist > 0 && (
          <linearGradient id={mist} x2="0" y2="1">
            <stop stopColor="#c4e4f4" stopOpacity="0" />
            <stop offset=".38" stopColor="#c4e4f4" stopOpacity=".20" />
            <stop offset=".57" stopColor="#c4e4f4" stopOpacity=".78" />
            <stop offset=".72" stopColor="#d9ebf3" stopOpacity=".49" />
            <stop offset="1" stopColor="#d9ebf3" stopOpacity="0" />
          </linearGradient>
        )}
        {weather.haze > 0 && (
          <linearGradient id={haze} x2="0" y2="1">
            <stop stopColor="#ceb193" stopOpacity=".27" />
            <stop offset=".48" stopColor="#d2ad80" stopOpacity=".85" />
            <stop offset=".75" stopColor="#c39470" stopOpacity=".48" />
            <stop offset="1" stopColor="#c39470" stopOpacity="0" />
          </linearGradient>
        )}
      </defs>
      {weather.cloud > .14 && (
        <g className="scenery-weather-cloud" opacity={weather.cloud * .52}>
          <path d={cloudFill} fill={daylight > .35 ? '#bccbd4' : '#5e6d8e'} />
          <path d={cloudEdge} fill="none" stroke={daylight > .35 ? '#e2edf1' : '#8f9db8'} strokeWidth="2.8" opacity=".43" />
        </g>
      )}
      {weather.haze > 0 && <rect className="scenery-weather-haze" width="660" height="280" fill={`url(#${haze})`} opacity={weather.haze} />}
      {weather.mist > 0 && (
        <g className="scenery-weather-mist" opacity={weather.mist}>
          <path d="M0 0H660V280H0Z" fill={`url(#${mist})`} />
          <path d="M261 172q68-9 145-2 109 9 254-2M290 181q66-4 127 4 99 2 240-3M395 191q89 2 221-4" fill="none" stroke="#e3f4fb" strokeWidth="1.4" strokeOpacity=".42" />
        </g>
      )}
      {weather.rain > 0 && (
        <g className={'scenery-weather-rain' + (heavy ? ' weather-heavy' : '')} fill="none" stroke="#dcecfa" strokeLinecap="round">
          {rain.slice(0, heavy ? 3 : 2).map(({ x, y, path, width, opacity }, field) => (
            <path key={field} d={path} className={`scenery-weather-rainfall rain-field-${field}`}
              style={{ '--rain-x': `${x}px`, '--rain-y': `${y}px` } as CSSProperties}
              strokeWidth={width} opacity={heavy && field === 0 ? .61 : opacity} />
          ))}
        </g>
      )}
      {weather.snow > 0 && (
        <g className={'scenery-weather-snow' + (heavy ? ' weather-heavy' : '')} fill="none" stroke="#f2f9fc" strokeLinecap="round">
          <path d={snow[0]} className="scenery-weather-snowfall" strokeWidth="2.6" opacity={heavy ? .80 : .72} />
          {heavy && <path d={snow[1]} className="scenery-weather-snowfall weather-second" strokeWidth="3.5" opacity=".71" />}
        </g>
      )}
    </g>
  );
});
