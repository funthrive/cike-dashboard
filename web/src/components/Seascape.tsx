import { memo, useEffect, useId, useRef, useState } from 'react';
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
    ['sky', 'sea', 'shade', 'sun-glow', 'moon-glow', 'moon-face', 'water-clip', 'distance', 'reef', 'beacon', 'channel', 'sail', 'sky-lit'].map((key) => [key, uid + key]),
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
  const moonColor = '#edf2ff';
  const light = sun.opacity >= moon.opacity ? sunColor : moonColor;
  const lightX = sun.opacity >= moon.opacity ? sun.x : moon.x;
  const lightStrength = Math.max(sun.opacity * sunlight, moon.opacity * moon.glow);
  const litMoon = moonLightPath(20, moon.illuminated, moon.waxing);
  return (
    <svg
      ref={svg}
      data-tone={tone}
      className={'seascape scenery' + (running ? '' : ' scenery-paused')}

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
        <radialGradient id={ids.distance}>
          <stop stopColor={light} stopOpacity={.18 + gold * .32} />
          <stop offset="1" stopColor={light} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={ids['sky-lit']}>
          <stop stopColor={light} stopOpacity={.18 + gold * .18} />
          <stop offset="1" stopColor={light} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ids.channel} x2="0%" y2="100%">
          <stop stopColor={light} stopOpacity={.23 + gold * .26} />
          <stop offset="1" stopColor={light} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.reef} x1="10%" y1="0%" x2="48%" y2="100%">
          <stop stopColor={nearLand} />
          <stop offset=".56" stopColor={shore} />
          <stop offset="1" stopColor={foreground} />
        </linearGradient>
        <linearGradient id={ids.sail} x1="0%" x2="100%" y2="18%">
          <stop stopColor="#a4bdd9" />
          <stop offset=".64" stopColor="#fff5d5" />
          <stop offset="1" stopColor="#fffbf3" />
        </linearGradient>
        <radialGradient id={ids.beacon}>
          <stop stopColor="#fff9ce" />
          <stop offset=".22" stopColor="#ffcd73" stopOpacity=".62" />
          <stop offset="1" stopColor="#ffb968" stopOpacity="0" />
        </radialGradient>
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
          {gold > 0 && <circle r={22 + gold * 5} fill="#fff9da" opacity={gold * .94} />}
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
      {/* Distant ridges are pale; closer faces turn away from the light.
          Share the same palette as the sea instead of compositing a bitmap. */}
      <ellipse cx={lightX} cy="159" rx="209" ry="101" fill={use('sky-lit')} opacity={lightStrength} />
      <g className="scenery-tone-fill" fill={farLand} opacity=".84">
        <path d="M0 156 226 117 302 94 331 112 355 107 386 131 411 123 434 139 452 137 480 151 500 155 523 168 553 174H0Z" />
        <path d="M554 174 579 163 596 147 608 143 634 120 642 121 660 102V177Z" />
      </g>
      <g fill={light} opacity=".12">
        <path d="M355 107 386 131 371 127 368 133ZM411 123 434 139 453 147 426 143Z" />
        <path d="M579 163 596 147 608 143 604 151 611 148 634 120 619 144Z" />
      </g>
      <g className="scenery-tone-fill" fill={nearLand}>
        <path d="M0 180 227 149 296 115 326 134 345 130 373 151 392 147 419 158 434 155 476 167 512 176H0Z" />
        <path d="M560 174 592 167 618 152 638 148 660 124V180Z" />
      </g>
      <ellipse cx={lightX} cy="174" rx="205" ry="34" fill={use('distance')} opacity={lightStrength} />
      <path className="scenery-tone-fill" fill={palette.depths} d="M0 174H660V280H0Z" />
      <path fill={use('sea')} d="M0 174H660V280H0Z" />
      <g clipPath={use('water-clip')}>
        <path transform={'translate(' + lightX + ' 0)'} fill={use('channel')} opacity={lightStrength}
          d="M-10 174H9L3 178 17 181 11 184 24 188 8 194 32 199 19 204 44 218 24 223 61 239 49 251 85 280H-89L-41 251-62 242-29 226-50 218-23 207-38 201-11 195-28 190-7 186-17 182-4 178Z"/>
        <path d="M311 174h367" stroke={sunColor} strokeOpacity={.15 + gold * .38 + daylight * .12} />
        {/* Let stronger weather raise ripple contrast without retiming an
            in-flight animation or jumping to another phase of the swell. */}
        <g className="scenery-water" fill="none" strokeLinecap="round" stroke="#e1f0ff"
          opacity={.27 + daylight * .09 + Math.min(.1, Math.max(-.06, (weather.waveSpeed - 1) * .12))}>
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
      {/* Two near headlands cast their reflections across the channel. */}
      <path className="scenery-tone-fill" fill={shore} opacity=".38"
        d="M185 180H463L439 188 463 190 414 197 462 202 363 216H185ZM660 182 565 188 599 194 586 197 660 202Z" />
      <path fill={use('reef')} d="M0 95 230 107 302 147 336 147 354 160 386 166 408 179 463 187 414 191 300 197H0ZM660 149 638 156 615 161 604 170 581 174 562 187 660 188Z" />
      <path fill={light} opacity=".15" d="M336 147 354 160 386 166 408 179 385 174 356 172ZM562 187 581 174 604 170 615 161 611 174 588 179Z" />
      <path d="M362 173q19 6 45 9m169 0q13-5 25-8" fill="none" stroke={light}
        strokeWidth=".9" strokeLinecap="round" opacity={.24 + daylight * .13} />
      <g className="scenery-lighthouse" transform="translate(619 163)">
        <path fill={foreground} d="M-14 0l5-5 12-1 9 3 5 3Z" />
        <path fill="#e5eefa" d="M-5-1l2-21h6L5-1Z" />
        <path fill="#60738f" d="M1-21h2L5-1H0Z" />
        <path fill="#c26d52" d="M-4-9l.5-6h7L4-9Z" />
        <path fill="#283c5c" d="M-5-22H5v2H-5Zm1 0v-6h8v6Zm-2-6 6-5 6 5Z" />
        <path fill="#fff0ac" d="M-2.6-27h5v4h-5Z" />
        <circle cy="-25" r="16" fill={use('beacon')} opacity={.2 + .8 * night}/>
        <path fill="#ffde91" d="M-1.5-6h2v3h-2Z" />
      </g>
      <g fill="#ffdf9d" opacity={night * .86}>
        <path d="M595 170h3v1h-3Zm6-3h2v2h-2Zm31-12h3v2h-3Zm4-2h2v2h-2ZM428 181h3v1h-3Z" />
        <path d="M614 191h8m-5 3h3m-7 4h12m-9 3h3m-8 4h14" fill="none" stroke="#ffdb94" strokeLinecap="round" opacity=".72" />
      </g>
      <g className="scenery-boat" transform="translate(540 198)">
        <path d="M-5 9 22 10 18 13H0Zm9 6h12l-5 7Z" fill={foreground} opacity=".4" />
        <path className="scenery-wake" d="M-29 6q15-2 29 0m-10 5q17-2 35-1M3 15h16" fill="none" stroke="#e3edf6" strokeOpacity=".72" />
        <g className="scenery-sail">
          <path d="M-3 0Q5-9 12-26V0Z" fill={use('sail')} />
          <path d="M12-26 9-2-3 0Z" fill="#cedaf0" opacity=".6"/>
          <path d="M14-21Q20-14 23 0H14Z" fill="#ffeaad" />
          <path d="M-6 2H29L22 7H1Z" fill="#10253b" />
          <path d="M-6 2H29L22 4H0Z" fill="#daa973" />
          <path d="M12-28V2" stroke="#374865" />
        </g>
      </g>
      <path fill={use('reef')} d="M0 154 266 158 328 193 351 194 381 208 422 219 451 225 358 236 0 263ZM660 214l-26 6-23 15-26 6-25 14-46 25h146Z" />
      <path fill={light} opacity=".12" d="M328 193 351 194 381 208 422 219 451 225 397 219 376 214ZM560 255l25-14 26-6 23-15-5 14-29 9Z" />
      <path className="scenery-tone-fill" fill={foreground} d="M0 207 231 184 306 225 345 229 369 247 408 251 467 280H0ZM660 232l-19 6-26 19-22-1-62 24h129Z" />
      <path fill="#0a1736" opacity=".52" d="M660 280h-97l33-15 14 2 20-12 15-3 15-11ZM270 280V225l57 14 25 17 38 5 40 19Z" />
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
