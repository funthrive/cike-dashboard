import type { SceneTone } from './sceneWeather';

const MIN = 60_000;
const DAY = 86_400_000;
const BEIJING = 8 * 3_600_000;
export const SCENE_HORIZON = 174;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => x * x * (3 - 2 * x);

function rgb(a: string, b: string, t: number) {
  const n = parseInt(a, 16);
  const m = parseInt(b, 16);
  return '#' + [16, 8, 0].map((s) => Math.round(mix((n >> s) & 255, (m >> s) & 255, t)).toString(16).padStart(2, '0')).join('');
}

const J2000 = Date.UTC(2000, 0, 1, 12);
const radians = Math.PI / 180;
const degrees = (x: number) => ((x % 360) + 360) % 360;
const sin = (x: number) => Math.sin(x * radians);

// Short lunar phase-angle series (Meeus, Astronomical Algorithms, §48).
// This is a lightweight geocentric approximation for artwork, not an ephemeris.
// UTC implements a continuous phase; Beijing midnight does not reset it.
export function moonPhaseAt(timestamp: number) {
  const t = (timestamp - J2000) / (DAY * 36525);
  const t2 = t * t;
  const d = degrees(297.8501921 + 445267.1114034 * t - .0018819 * t2);
  const m = degrees(357.5291092 + 35999.0502909 * t - .0001536 * t2);
  const moonM = degrees(134.9633964 + 477198.8675055 * t + .0087414 * t2);
  const elongation = degrees(d + 6.289 * sin(moonM) - 2.1 * sin(m) +
    1.274 * sin(2 * d - moonM) + .658 * sin(2 * d) + .214 * sin(2 * moonM) + .11 * sin(d));
  const illuminated = (1 - Math.cos(elongation * radians)) / 2;
  return { illuminated, waxing: elongation < 180 };
}

// Project the illuminated hemisphere onto the disk. The terminator is a
// half-ellipse whose width falls to zero at quarter. North-up stylization:
// waxing has its bright limb on the right; waning on the left.
export function moonLightPath(r: number, illuminated: number, waxing: boolean) {
  if (illuminated <= .0001) return '';
  const limb = waxing ? 1 : 0;
  const cosine = 1 - 2 * illuminated;
  const width = Math.round(Math.abs(cosine) * r * 1e5) / 1e5;
  const terminator = width < .00001
    ? `L0 ${-r}`
    : `A${width} ${r} 0 0 ${cosine >= 0 ? 1 - limb : limb} 0 ${-r}`;
  return `M0 ${-r}A${r} ${r} 0 0 ${limb} 0 ${r}${terminator}Z`;
}

// Deep night, blue hour, sunrise, late morning, noon, golden hour, dusk and night.
// Use a continuously blended recipe, not a user theme or a location lookup.
const stops = [
  [0,    '0d1938', '253962', '526681', '37566e', '0a2042', '142747'],
  [4.7,  '141f42', '364267', '80697f', '4f626f', '172944', '192b4a'],
  [5.6,  '282e58', '896777', 'e09079', '757779', '293649', '28314b'],
  [6,    '465682', 'e19a9e', 'ffd6bd', 'ab8792', '33425d', '28374e'],
  [6.45, '507b93', 'dcb4a0', 'ffe2b3', 'a5a9c3', '315274', '294158'],
  [8.4,  '477faf', '91b9dd', 'f6e0ad', '7ca2c4', '245078', '203755'],
  [12,   '367eaf', '82b8e5', 'f0dfb6', '659dca', '26527e', '1a385a'],
  [15.3, '477ca6', '97b7d6', 'f6d59f', '829abb', '305578', '223a55'],
  [17.45,'615580', 'c37575', 'ffd08b', 'b09887', '3f4e60', '38374f'],
  [18,   '493b71', 'be6381', 'ffb46d', 'b17170', '423451', '392f53'],
  [18.46,'383760', '996283', 'df8e80', '806d88', '2a375b', '2d3151'],
  [19.6, '16234d', '414878', '746b89', '4a5e85', '182b56', '1e2a50'],
  [22.5, '101d40', '2a3e67', '526681', '3a5671', '10234b', '142747'],
  [24,   '0d1938', '253962', '526681', '37566e', '0a2042', '142747'],
] as const;

// Optional decimal Beijing hours for the same date. The app does not look up
// weather, location or sunrise data; it normally uses its seasonal scene clock.
export type DaylightWindow = { sunrise: number; sunset: number };
export type SolarInstants = Readonly<{ sunrise: number; sunset: number }>;

// Turn provider epoch milliseconds into today's Beijing scene hours.
// The cached pair expires at the next midnight without another network call.
export function daylightWindowAt(timestamp: number, solar: SolarInstants | null | undefined): DaylightWindow | undefined {
  if (!solar || !Number.isSafeInteger(solar.sunrise) || !Number.isSafeInteger(solar.sunset)) return;
  const midnight = Math.floor((timestamp + BEIJING) / DAY) * DAY - BEIJING;
  if (solar.sunrise <= midnight || solar.sunset <= solar.sunrise || solar.sunset >= midnight + DAY) return;
  return { sunrise: (solar.sunrise - midnight) / 3_600_000, sunset: (solar.sunset - midnight) / 3_600_000 };
}

// Sky, mid-sky, horizon, waterline, deep water, text-side shade, and land layers.
const grades = {
  muted: {
    day: ['576b84', '899eb3', 'b4c0cc', '8397ad', '425b79', '26344b', '8f9eae', '5f728a', '35465b', '243247'],
    night: ['101b2f', '26374f', '526276', '405974', '13253e', '17273e', '456076', '2b3d57', '1b2e47', '131f37'],
  },
  precipitation: {
    day: ['43517e', '7486b8', 'a4b3d9', '7084bc', '344477', '242c52', '8092b8', '556493', '373e66', '242c51'],
    night: ['10152f', '242c55', '4c5d88', '3b4a79', '121e43', '171d3f', '495d89', '2d3b64', '1c2750', '131b3b'],
  },
} as const;

export function sceneAt(timestamp: number, daylightWindow?: DaylightWindow, tone: SceneTone = 'sunlit') {
  const local = new Date(timestamp + BEIJING);
  const hour = (
    local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60 + local.getUTCMilliseconds() / MIN
  ) / 60;
  const year = local.getUTCFullYear();
  const date = Date.UTC(year, local.getUTCMonth(), local.getUTCDate());
  const yearStart = Date.UTC(year, 0, 1);
  const day = (date - yearStart) / DAY;
  const yearLength = (Date.UTC(year + 1, 0, 1) - yearStart) / DAY;
  // Decorative seasonal timing. Smoothly later evenings and earlier mornings in summer.
  const season = Math.cos((day - 172) * 2 * Math.PI / yearLength);
  const valid = daylightWindow && Number.isFinite(daylightWindow.sunrise) && Number.isFinite(daylightWindow.sunset) &&
    daylightWindow.sunrise > 0 && daylightWindow.sunrise < daylightWindow.sunset && daylightWindow.sunset < 24;
  const sunrise = valid ? daylightWindow.sunrise : 6 - .7 * season;
  const sunset = valid ? daylightWindow.sunset : 18 + .86 * season;
  const paletteHour = hour < sunrise
    ? hour / sunrise * 6
    : hour < sunset
      ? 6 + (hour - sunrise) / (sunset - sunrise) * 12
      : 18 + (hour - sunset) / (24 - sunset) * 6;
  const i = stops.findIndex(([when]) => when > paletteHour);
  const a = stops[i - 1];
  const b = stops[i];
  const blend = ease((paletteHour - a[0]) / (b[0] - a[0]));
  const base = {
    sky: rgb(a[1], b[1], blend), mist: rgb(a[2], b[2], blend), horizon: rgb(a[3], b[3], blend),
    shallows: rgb(a[4], b[4], blend), depths: rgb(a[5], b[5], blend), cape: rgb(a[6], b[6], blend),
  };

  const edge = Math.min(hour - sunrise, sunset - hour);
  const daylight = ease(clamp(edge / 1.32));
  const twilight = ease(clamp(-edge / .55));
  const gold = Math.max(
    1 - clamp(Math.abs(hour - sunrise) / 1.65),
    1 - clamp(Math.abs(hour - sunset) / 1.7),
  );
  const night = ease(clamp(-edge / .95));
  const sun = {
    // The center meets the water line exactly at each boundary. Keep the sun
    // steady during the rest of daylight rather than tracing a full orbit.
    x: 548,
    y: SCENE_HORIZON - 98 * daylight + 37 * twilight,
    opacity: 1 - twilight,
  };
  const phase = moonPhaseAt(timestamp);
  const moon = {
    // In view at every night hour, including on narrow phone screens.
    x: 555,
    y: 82,
    opacity: (.81 + .19 * phase.illuminated) * night,
    glow: phase.illuminated ** .7,
    ...phase,
  };
  const grade = tone === 'sunlit' ? null : grades[tone];
  const shift = (color: string, i: number, opacity = .83) =>
    grade ? rgb(color.slice(1), rgb(grade.day[i], grade.night[i], night).slice(1), opacity) : color;
  const palette = {
    sky: shift(base.sky, 0),
    mist: shift(base.mist, 1, .86 - .17 * gold),
    horizon: shift(base.horizon, 2, .88 - .48 * gold),
    shallows: shift(base.shallows, 3),
    depths: shift(base.depths, 4),
    cape: shift(base.cape, 5, .92),
  };
  return {
    palette, sunrise, sunset, sun, moon, daylight, night, gold,
    sunColor: rgb(tone === 'sunlit' ? 'fff6d5' : tone === 'muted' ? 'ebeef5' : 'e1e8ff',
      hour <= (sunrise + sunset) / 2 ? 'ffd8b8' : 'ffbe83', gold),
    farLand: shift(rgb('476181', '7899b5', daylight), 6),
    nearLand: shift(rgb('293b5d', '4b6d92', daylight), 7),
    shore: shift(rgb('162944', '2b4c72', daylight), 8),
    foreground: shift(rgb('101d37', '203b5a', daylight), 9),
  };
}
