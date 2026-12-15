import { copy } from './../translations';
const paths = {
  status: 'M2 12h5l3-8 4 16 3-8h5',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2',
  ai: 'M10.5 3c-1 6-2.5 7.5-8 9 5.5 1.5 7 3 8 9 1.5-6 3-7.5 8-9-5-1.5-6.5-3-8-9Zm8.5-1v6m-3-3h6m-3 12v4m-2-2h4',
  settings:
    'M4 6h5m5 0h6M4 12h10m5 0h1M4 18h1m5 0h10M9 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm5 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0ZM5 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z',
  refresh: 'M20 4v6h-6m6 0a8 8 0 1 0-.6 6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  left: 'm14 6-6 6 6 6',
  right: 'm10 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  pc: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 18v3m-4 0h8',
  mobile: 'M7 4q0-2 2-2h6q2 0 2 2v16q0 2-2 2H9q-2 0-2-2ZM11 19h2',
  tablet: 'M6 3h12q2 0 2 2v14q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM11 18h2',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18M8 14h1m3 0h1m-5 3h1',
  check: 'm4 12 5 5 11-11',
  plus: 'M5 12h14M12 5v14',
  close: 'm6 6 12 12M18 6 6 18',
  chart: 'M5 20V9m7 11V4m7 16v-7',
  grid: 'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
  link: 'M13 4h7v7M20 4 10 14M9 5H6q-2 0-2 2v11q0 2 2 2h11q2 0 2-2v-3',
  logout: 'M11 4H5v16h6M10 12h12m-5-5 5 5-5 5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hide: 'M3 3l18 18M9 5.5Q10 5 12 5c6 0 10 7 10 7l-3 4m-3 2C9 21 4 15 2 12l3-4m5 2a3 3 0 0 0 4 4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
  people: 'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 20v-1q0-4 5-4h6q5 0 5 4v1m-1-16q5 4 0 8m3 3q3 1 3 5',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8 12l3 3 5-6',
  steps:
    'M4 14c-1-5 1-10 4-10 2 0 3 2 2 6l-1 4Zm.5 3h4v1a2 2 0 1 1-4 0ZM15 12l-1-5c-1-3 0-5 2-5 3 0 5 5 4 10Zm.5 3h4v1a2 2 0 1 1-4 0Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h.5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 2 6 2 8H4c0-2 2-2 2-8ZM10 20q2 3 4 0',
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <span className="brand">
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" fill="none">
        <rect width="34" height="34" rx="11" fill="#137568" />
        <path
          d="M6 19h5c2.5-11 10-11 12.5 0H28M8 23h9m4 0h4"
          stroke="#edfef6"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <circle cx="23" cy="9" r="2.6" fill="#ffe592" />
      </svg>
      {copy("此刻")}
    </span>
  );
}
