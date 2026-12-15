import { bilingual } from '../locale';
import { copy } from './../translations';

export type WeatherCredit = Readonly<{
  source: 'qweather' | 'amap' | 'openweather';
  entries: readonly string[];
}>;

const providers = {
  qweather: { label: '和风天气', link: 'https://www.qweather.com/' },
  amap: { label: '高德地图', link: 'https://lbs.amap.com/api/webservice/guide/api/weatherinfo' },
  openweather: { label: 'OpenWeather', link: 'https://openweathermap.org/' },
} as const;
const qweatherLinks = new Set([
  'https://developer.qweather.com/attribution.html',
  'https://dev.qweather.com/docs/terms/attribution/',
  'https://www.qweather.com/',
]);
const external = { target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' } as const;

export function readWeatherCredit(source: unknown, attributions: unknown): WeatherCredit | null {
  const provider = source === undefined ? 'openweather' : source; // Pre-provider cache format.
  if (provider !== 'qweather' && provider !== 'amap' && provider !== 'openweather') return null;
  if (attributions == null) return { source: provider, entries: [] };
  // Metadata is validated server-side. Never coerce or silently drop entries
  // from a malformed attribution list, and never treat returned text as HTML.
  if (!Array.isArray(attributions) || !attributions.every((entry) =>
    typeof entry === 'string' && entry.trim().length > 0
  )) return null;
  return { source: provider, entries: attributions as string[] };
}

export function sameWeatherCredit(a: WeatherCredit | null, b: WeatherCredit | null) {
  return a === b || (
    !!a && !!b && a.source === b.source && a.entries.length === b.entries.length &&
    a.entries.every((entry, index) => entry === b.entries[index])
  );
}

export function WeatherAttribution({ credit, previous }: { credit: WeatherCredit | null; previous: WeatherCredit | null }) {
  const rows = [credit, !sameWeatherCredit(credit, previous) ? previous : null].filter(row => row !== null);
  if (!rows.length) return null;
  return (
    <footer className="weather-credit" aria-label={copy("天气数据来源")}>
      {rows.map(({ source, entries }, index) => {
        const officialCredit = source === 'qweather' ? entries.find(entry => qweatherLinks.has(entry)) : undefined;
        const otherCredits = entries.filter(entry => entry !== officialCredit);
        return (
          <div className="weather-credit-row" key={source + '-' + index}>
            <span className="weather-credit-line">
              {bilingual('天气服务由 ', 'Weather data provided by ')}
              <a className="weather-credit-provider" href={officialCredit ?? providers[source].link} {...external}>
                {copy(providers[source].label)}
              </a>
              {bilingual(' 支持', '')}
            </span>
            {otherCredits.map((entry, n) => source === 'qweather' && qweatherLinks.has(entry)
              ? <a key={n} className="weather-credit-note" href={entry} {...external}>{entry}</a>
              : <span key={n} className="weather-credit-note">{entry}</span>)}
          </div>
        );
      })}
    </footer>
  );
}
