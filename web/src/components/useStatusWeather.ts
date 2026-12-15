import { useEffect, useRef, useState } from 'react';
import { CALM_WEATHER, sceneTone, weatherSceneFromLookup, type SceneWeather } from './sceneWeather';
import { daylightWindowAt, type SolarInstants } from './sceneTime';
import { readWeatherCredit, sameWeatherCredit, type WeatherCredit } from './WeatherAttribution';

export type StatusWeather = {
  appearance: SceneWeather;
  previous: SceneWeather | null;
  credit: WeatherCredit | null;
  previousCredit: WeatherCredit | null;
  solar: SolarInstants | null;
  revision: number | null;
  change: number;
};
export const NO_WEATHER: StatusWeather = {
  appearance: CALM_WEATHER, previous: null, credit: null, previousCredit: null, solar: null, revision: null, change: 0,
};
const VISIT_FOLLOWUP_MS = 7000;
const CACHED_POLL_MS = 90_000;
const WEATHER_DEADLINE_MS = 10_000;
const FADE_CLEANUP_MS = 720;

function sameScene(a: SceneWeather, b: SceneWeather) {
  return a.cloud === b.cloud && a.rain === b.rain && a.snow === b.snow && a.mist === b.mist &&
    a.haze === b.haze && a.waveSpeed === b.waveSpeed && a.label === b.label && a.city === b.city;
}

// Weather revisions can change display text or paint parameters without
// changing the particle field. Keep its key and animation clock in that case.
function sameWeatherRegime(a: SceneWeather, b: SceneWeather) {
  return a.rain === b.rain && a.snow === b.snow && a.mist === b.mist &&
    a.haze === b.haze && sceneTone(a) === sceneTone(b);
}

// Only the first eligible home view can request a provider refresh. Other
// routes read server-authorized cache only, never using the viewer's location.
export function useStatusWeather(scope: string | null, mode: 'hold' | 'blocked' | 'cached' | 'visit') {
  const [state, setState] = useState({ scope, weather: NO_WEATHER });
  const weather = state.scope === scope ? state.weather : NO_WEATHER;
  const scheduleState = useRef({ scope, visited: false, due: 0, denied: false });
  const blocked = !scope || mode === 'blocked';
  function setWeather(next: StatusWeather | ((current: StatusWeather) => StatusWeather)) {
    setState(current => {
      const previous = current.scope === scope ? current.weather : NO_WEATHER;
      const value = typeof next === 'function' ? next(previous) : next;
      if (value === previous && current.scope === scope) return current;
      return { scope, weather: value };
    });
  }
  useEffect(() => {
    if (!weather.previous) return;
    const version = weather.change;
    const timer = window.setTimeout(() => setWeather((current) =>
      current.change === version ? { ...current, previous: null, previousCredit: null } : current
    ), FADE_CLEANUP_MS);
    return () => window.clearTimeout(timer);
  }, [scope, weather.change, weather.previous]);

  useEffect(() => {
    if (scheduleState.current.scope !== scope)
      scheduleState.current = { scope, visited: false, due: 0, denied: false };
    const cadence = scheduleState.current;
    if (blocked) {
      cadence.due = 0;
      setWeather(NO_WEATHER);
      return;
    }
    if (mode === 'hold') return;
    let active = true;
    if (!cadence.due || (mode === 'visit' && !cadence.visited))
      cadence.due = Date.now() + 120; // Let the live card/route paint first.
    let timer: number | undefined;
    let inFlight: AbortController | undefined;
    const cancelRequest = () => {
      const current = inFlight;
      inFlight = undefined;
      current?.abort();
    };

    function schedule() {
      window.clearTimeout(timer);
      if (!active || cadence.denied || document.hidden || inFlight) return;
      timer = window.setTimeout(() => void read(), Math.max(0, cadence.due - Date.now()));
    }
    async function read() {
      if (!active || cadence.denied || document.hidden || inFlight) return;
      const visit = mode === 'visit' && !cadence.visited;
      if (visit) cadence.visited = true;
      cadence.due = Date.now() + (visit ? VISIT_FOLLOWUP_MS : CACHED_POLL_MS);
      const request = new AbortController();
      inFlight = request;
      const deadline = window.setTimeout(() => request.abort(), WEATHER_DEADLINE_MS);
      try {
        const response = await fetch(import.meta.env.BASE_URL + (visit ? 'api/weather' : 'api/weather?cached=1'), {
          credentials: 'same-origin', cache: 'no-store', signal: request.signal,
        });
        if (inFlight !== request || document.hidden) return;
        if (response.status === 401 || response.status === 403) {
          cadence.denied = true;
          setWeather(NO_WEATHER);
          window.dispatchEvent(new Event(response.status === 401 ? 'session-ended' : 'access-changed'));
          return;
        }
        if (!response.ok) return;
        const value: unknown = await response.json();
        if (inFlight !== request || document.hidden || request.signal.aborted) return;
        const body = value as {
          revision?: unknown;
          weather?: { source?: unknown; attributions?: unknown; solar?: { sunrise?: unknown; sunset?: unknown } } | null;
        } | null;
        if (!body || !Object.hasOwn(body, 'weather')) return;
        if (body.weather === null) {
          // An authoritative empty reading can represent lost location access.
          setWeather(NO_WEATHER);
          return;
        }
        if (!body.weather || typeof body.weather !== 'object') return;
        const credit = readWeatherCredit(body.weather.source, body.weather.attributions);
        if (!credit) {
          setWeather(NO_WEATHER);
          return;
        }
        const appearance = weatherSceneFromLookup(value);
        const candidate = body.weather?.solar;
        const receivedSolar = typeof candidate?.sunrise === 'number' && typeof candidate?.sunset === 'number'
          ? { sunrise: candidate.sunrise, sunset: candidate.sunset } : null;
        const revision = typeof body.revision === 'number' && Number.isSafeInteger(body.revision)
          ? body.revision : null;
        const now = Date.now();
        setWeather((current) => {
          const sameCredit = sameWeatherCredit(current.credit, credit);
          // Keep the first valid day boundary during this visit, even if
          // a later weather revision changes it by a few seconds.
          const solar = daylightWindowAt(now, current.solar) ? current.solar :
            daylightWindowAt(now, receivedSolar) ? receivedSolar : null;
          if (sameScene(current.appearance, appearance)) {
            return current.revision === revision && current.solar === solar && sameCredit
              ? current : { ...current, revision, solar, credit };
          }
          if (sameWeatherRegime(current.appearance, appearance))
            return { ...current, appearance, solar, revision, credit };
          // Fade from what the viewer actually saw, not a previous server
          // snapshot which may never have been visible on this device.
          return {
            appearance, solar, revision, credit, change: current.change + 1,
            previous: current.appearance, previousCredit: current.credit,
          };
        });
      } catch {
        // A failed cache read leaves the last authorized result on screen.
      } finally {
        window.clearTimeout(deadline);
        if (!active || inFlight !== request) return;
        inFlight = undefined;
        schedule();
      }
    }
    const visible = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        cancelRequest();
      } else {
        schedule();
      }
    };
    schedule();
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      window.clearTimeout(timer);
      cancelRequest();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [scope, mode, blocked]);
  return blocked ? NO_WEATHER : weather;
}
