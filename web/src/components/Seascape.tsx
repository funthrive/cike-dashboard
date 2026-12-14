import { memo, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { CALM_WEATHER, sceneTone, type SceneWeather } from './sceneWeather';
import { WeatherSceneLayers } from './WeatherScene';
import { sceneAt, moonLightPath, type DaylightWindow } from './sceneTime';
import './Seascape.css';

// Each compound path contains separate subpaths, retaining the fine ripples
// while giving the renderer a handful of animation targets instead of dozens.
const rounded = (n: number) => Math.round(n * 100) / 100;
const starLayers = Array.from({ length: 3 }, (_, layer) => ({
  twinkle: layer > 0,
  paths: Array.from({ length: 3 }, (_, size) =>
    Array.from({ length: 38 }, (_, i) => {
      const kind = i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0;
      const group = i % 3 !== 2 ? 0 : i % 2 === 0 ? 1 : 2;
      if (kind !== size || group !== layer) return '';
      const x = 290 + (i * 109) % 363;
      const y = 8 + (i * 73) % 117;
      const r = [.68, 1.2, 1.65][size];
      const diameter = 2 * r;
      return `M${rounded(x - r)} ${y}a${r} ${r} 0 1 0 ${diameter} 0a${r} ${r} 0 1 0 -${diameter} 0Z`;
    }).join('')
  ),
}));
const waterLayers = Array.from({ length: 2 }, (_, layer) =>
  Array.from({ length: 3 }, (_, depth) =>
    Array.from({ length: 9 }, (_, j) => {
      const i = layer + (depth * 9 + j) * 2;
      const x = 291 + (i * 83) % 386;
      const y = 178 + i * 1.92;
      const length = 12 + (i * 19) % 24 + (y - 178) * .52;
      const lift = .6 + (y - 178) * .02;
      return `M${x} ${rounded(y)}q${rounded(length * .24)} ${rounded(-lift)} ${rounded(length * .48)} 0t${rounded(length * .52)} 0`;
    }).join('')
  )
);
const rayLayers = Array.from({ length: 3 }, (_, phase) =>
  Array.from({ length: 3 }, (_, depth) =>
    Array.from({ length: 2 }, (_, j) => {
      const i = phase + (depth * 2 + j) * 3;
      const y = 177 + i * 5.85;
      const width = 7 + (i * 19) % 18 + i * 2.8;
      const x = (i * 31) % 24 - 12 - width / 2;
      return `M${rounded(x)} ${rounded(y)}q${rounded(width * .4)} ${rounded(.45 + i / 16)} ${rounded(width)} 0`;
    }).join('')
  )
);

const StarPaths = memo(function StarPaths() {
  return starLayers.map(({ paths, twinkle }, i) => (
    <g key={i} className={twinkle ? `scenery-stars-pulse scenery-stars-pulse-${i}` : undefined}>
      {paths.map((d, j) => d && <path key={j} d={d} opacity={[.46, .62, .82][j]} />)}
    </g>
  ));
});
const WaterPaths = memo(function WaterPaths() {
  return waterLayers.map((paths, i) => (
    <g key={i} className={'scenery-current scenery-current-' + (i ? 'two' : 'one')}>
      {paths.map((d, j) => <path key={j} d={d} opacity={[.65, .7, .74][j]} strokeWidth={[.9, 1.3, 1.7][j]} />)}
    </g>
  ));
});
const RayPaths = memo(function RayPaths() {
  return rayLayers.map((paths, i) => (
    <g key={i} className={`scenery-glint scenery-glint-${i}`}>
      {paths.map((d, j) => <path key={j} d={d} opacity={[.72, .54, .36][j]} strokeWidth={[1.35, 1.55, 1.75][j]} />)}
    </g>
  ));
});

export const Seascape = memo(function Seascape({
  now, weather = CALM_WEATHER, previousWeather, weatherChange = 0, daylightWindow,
}: {
  now?: number; night?: boolean; weather?: SceneWeather; previousWeather?: SceneWeather | null;
  weatherChange?: number; daylightWindow?: DaylightWindow;
}) {
  const uid = useId();
  const ids = Object.fromEntries(
    ['sky', 'sea', 'shade', 'sun-glow', 'moon-glow', 'moon-face', 'water-clip'].map((key) => [key, uid + key]),
  );
  const use = (key: string) => `url(#${ids[key]})`;
  const svg = useRef<SVGSVGElement>(null);
  const tracksOwnClock = now === undefined;
  const [running, setRunning] = useState(true);
  const [localClock, setLocalClock] = useState(Date.now);
  useEffect(() => {
    let intersecting = true;
    const sync = () => {
      const visible = intersecting && !document.hidden;
      setRunning(visible);
      if (visible && tracksOwnClock) setLocalClock(Date.now());
    };
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      intersecting = entry.isIntersecting;
      sync();
    });
    if (observer && svg.current) observer.observe(svg.current);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [tracksOwnClock]);
  useEffect(() => {
    if (!running || !tracksOwnClock) return;
    const timer = window.setInterval(() => setLocalClock(Date.now()), 12_000);
    return () => window.clearInterval(timer);
  }, [running, tracksOwnClock]);

  const tone = sceneTone(weather);
  const { palette, sun, moon, daylight, night, gold, sunColor, farLand, nearLand, shore, foreground } = sceneAt(now ?? localClock, daylightWindow, tone);
  const sunlight = tone === 'sunlit' ? 1 : tone === 'muted' ? .64 : .42;
  const moonColor = '#e9efff';
  const litMoon = moonLightPath(20, moon.illuminated, moon.waxing);
  return (
    <svg
      ref={svg}
      data-tone={tone}
      className={'seascape scenery' + (running ? '' : ' scenery-paused')}
      style={weather.waveSpeed !== 1 ? {
        '--scene-wave-one': (7 / weather.waveSpeed).toFixed(2) + 's',
        '--scene-wave-two': (5.4 / weather.waveSpeed).toFixed(2) + 's',
      } as CSSProperties : undefined}
      viewBox="0 0 660 280"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs className="scenery-tone-stops">
        <linearGradient id={ids.sky} x2="0%" y2="100%">
          <stop stopColor={palette.sky} />
          <stop offset=".36" stopColor={palette.mist} />
          <stop offset=".64" stopColor={palette.horizon} />
        </linearGradient>
        <linearGradient id={ids.sea} x2="0%" y2="100%">
          <stop stopColor={palette.shallows} />
          <stop offset=".32" stopColor={palette.shallows} stopOpacity=".79" />
          <stop offset="1" stopColor={palette.depths} />
        </linearGradient>
        <linearGradient id={ids.shade}>
          <stop stopColor={palette.cape} />
          <stop offset=".29" stopColor={palette.cape} stopOpacity=".97" />
          <stop offset=".60" stopColor={palette.cape} stopOpacity=".66" />
          <stop offset=".85" stopColor={palette.cape} stopOpacity=".08" />
          <stop offset="1" stopColor={palette.cape} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={ids['sun-glow']}>
          <stop stopColor={sunColor} stopOpacity=".82" />
          <stop offset=".42" stopColor={sunColor} stopOpacity=".47" />
          <stop offset="1" stopColor={sunColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={ids['moon-glow']}>
          <stop stopColor={moonColor} stopOpacity=".52" />
          <stop offset=".41" stopColor={moonColor} stopOpacity=".21" />
          <stop offset="1" stopColor={moonColor} stopOpacity="0" />
        </radialGradient>
        <clipPath id={ids['moon-face']}><path d={litMoon} /></clipPath>
        <clipPath id={ids['water-clip']}><path d="M0 174H660V280H0Z" /></clipPath>
      </defs>
      <path fill={use('sky')} d="M0 0H660V280H0Z" />
      {night > 0 && (
        <g className="scenery-stars" fill="#eaf4ff" opacity={night * .92}>
          <StarPaths />
        </g>
      )}
      {(daylight > 0 || gold > 0) && <g opacity={daylight * .37 + gold * .34} fill="none" stroke={sunColor} strokeLinecap="round">
        <path className="scenery-cloud" d="M300 124q101 6 161-12t174 0M388 130q86 2 169-5t88 2" strokeWidth="2.6" />
        <path className="scenery-cloud-high" d="M407 65q68-9 151 0t126-1M498 75q76 6 144-2" strokeWidth="1.2" />
      </g>}
      {sun.opacity > 0 && (
        <g className="scenery-sun" transform={`translate(${sun.x} ${sun.y})`} opacity={sun.opacity * sunlight}>
          <g className="scenery-sun-halo">
            <circle r={77 + gold * 39} fill={use('sun-glow')} />
            {[32, 46, 62].map((r) => (
              <circle key={r} r={r + gold * 4} fill="none" stroke={sunColor} strokeOpacity={.11 + gold * .14} />
            ))}
          </g>
          <circle r={23 + gold * 5} fill={sunColor} />
        </g>
      )}
      {moon.opacity > 0 && (
        <g className="scenery-moon" transform={`translate(${moon.x} ${moon.y})`} opacity={moon.opacity}>
          <circle r="64" fill={use('moon-glow')} opacity={moon.glow} />
          <circle r="20" fill="#9eb1ce" opacity={.29 * (1 - moon.illuminated)} />
          {litMoon && (
            <g className="scenery-moon-lit" fill={moonColor} clipPath={use('moon-face')}>
              <circle r="20" />
              <circle cx="-7" cy="-4" r="4.5" fill="#a4b6da" opacity=".48" />
              <circle cx="4" cy="6" r="5.3" fill="#a4b6da" opacity=".38" />
              <circle cx="-9" cy="9" r="2.6" fill="#a4b6da" opacity=".51" />
            </g>
          )}
        </g>
      )}
      {daylight > 0 && <g className="scenery-birds" stroke="#243d5c" fill="none" strokeWidth="1.6" strokeLinecap="round" opacity={daylight * .9}>
        <path d="M452 94q6-3 11 3 3-7 11-7M476 79q4-1 8 2 2-5 8-5M491 103q3-1 6 1 1-3 5-3" />
      </g>}
      <g className="scenery-tone-fill" fill={farLand}>
        <path d="M120 155 291 91l85 40 34-9 31 18 30 7 44 28H0Z" />
        <path d="M660 116 640 135 620 148 599 163 577 174 660 181Z" />
      </g>
      <path className="scenery-tone-fill" d="m160 159 137-46 46 13 35 19 36 4 44 17 46 11H120Z" fill={nearLand} />
      <path className="scenery-tone-fill" d="M573 180q33-12 49-22t38-22v46Z" fill={nearLand} />
      <path className="scenery-tone-fill" fill={palette.depths} d="M0 174H660V280H0Z" />
      <path fill={use('sea')} d="M0 174H660V280H0Z" />
      <g clipPath={use('water-clip')}>
        <path d="M311 174h367" stroke={sunColor} strokeOpacity={.15 + gold * .38 + daylight * .12} />
        <g className="scenery-water" fill="none" strokeLinecap="round" stroke="#e1f0ff" opacity={.27 + daylight * .09}>
          <WaterPaths />
        </g>
        {[
          { body: sun, color: sunColor, opacity: sun.opacity * sunlight * (.53 + gold * .4) },
          { body: moon, color: moonColor, opacity: moon.opacity * moon.glow * .61 },
        ].map(({ body, color, opacity }, i) => opacity > 0 && (
          <g key={i} transform={`translate(${body.x} 0)`} opacity={opacity} stroke={color} fill="none" strokeLinecap="round">
            <RayPaths />
          </g>
        ))}
      </g>
      <path className="scenery-tone-fill" fill={shore} d="M0 102 224 99 323 151 364 152 400 168 451 178 472 188 352 195 0 197ZM660 162l-36 7-23 15-46 10 105 3Z" />
      <path className="scenery-tone-fill" fill={foreground} d="m0 163 274 4 48 13 56 32 56 7 27 8-125 5L0 273ZM660 220l-31 9-22 13-33 6-60 32h146Z" />
      <g transform="translate(489 209)">
        <path className="scenery-wake" d="M-23 7q12-2 25 0m-13 5q17-2 35-1" fill="none" stroke="#e3edf6" strokeOpacity=".58" />
        <g className="scenery-sail">
          <path fill="#fffbdf" d="m0 0 11-22V0Zm13-18L20 0h-7Z" />
          <path d="M-4 2h29l-6 4H2Z" fill="#143847" />
          <path d="M11-24V2" stroke="#27486a" />
        </g>
      </g>
      <path className="scenery-tone-fill" fill={foreground} d="M0 205q220-35 289 26l46 14 18 12 60 10 47 13H0ZM660 246l-47 18-22-2-49 18h118Z" />
      {previousWeather && (
        <g className="weather-fade-out" key={'weather-' + (weatherChange - 1)}>
          <WeatherSceneLayers weather={previousWeather} id={uid + '-weather-' + (weatherChange - 1)} daylight={daylight} />
        </g>
      )}
      <g className={weatherChange ? 'weather-fade-in' : undefined} key={'weather-' + weatherChange}>
        <WeatherSceneLayers weather={weather} id={uid + '-weather-' + weatherChange} daylight={daylight} />
      </g>
      <path fill={use('shade')} d="M0 0H660V280H0Z" />
    </svg>
  );
});
