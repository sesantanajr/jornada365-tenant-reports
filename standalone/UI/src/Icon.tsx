const paths = {
  overview: 'M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z',
  identity: 'M3 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1 M13.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4a4 4 0 0 1 0 7 M18 15a5 5 0 0 1 3 5',
  devices: 'M11 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2 M5 21h6 M8 17v4 M15 10h7v11h-7z M18 18h1',
  security: 'M12 2 3.5 5.5V11c0 5.3 4.9 9.1 8.5 11 3.6-1.9 8.5-5.7 8.5-11V5.5L12 2z M8.4 11.6l2.5 2.5 4.8-5.1',
  licensing: 'M3 5h18v14H3z M3 9h18 M7 15h3 M14 15h3',
  directory: 'M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 10h18',
  services: 'M7 19h11a4.5 4.5 0 1 0-.5-9A6.5 6.5 0 0 0 5 8a5.6 5.6 0 0 0 2 11z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
  menu: 'M3 6h18M3 12h18M3 18h18',
  close: 'M5 5l14 14M19 5 5 19',
  next: 'm9 5 7 7-7 7',
  prev: 'm15 5-7 7 7 7',
  arrow: 'M4 12h16 M14 6l6 6-6 6',
  chevron: 'm6 9 6 6 6-6',
  up: 'M12 20V4 M6 10l6-6 6 6',
  down: 'M12 4v16 M6 14l6 6 6-6',
  sort: 'M7 20V4 M3 8l4-4 4 4 M17 4v16 M13 16l4 4 4-4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20 14.3A9 9 0 0 1 9.7 4 8.8 8.8 0 1 0 20 14.3z',
  exit: 'M11 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6 M10 12h11 M16 7l5 5-5 5',
  download: 'M12 3v12m-5-5 5 5 5-5M3 16v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3',
  refresh: 'M20 4v6h-6 M20 10a8.3 8.3 0 1 0-1.5 7',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 11v5 M12 8h.01',
  warning: 'M10.5 4a1.7 1.7 0 0 1 3 0l8 14a1.7 1.7 0 0 1-1.5 2.5H4A1.7 1.7 0 0 1 2.5 18z M12 9v4 M12 17h.01',
  table: 'M3 4h18v16H3z M3 9h18 M3 14.5h18 M10 9v11',
  filter: 'M3 6h18M6 12h12M10 18h4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  building: 'M4 21V5l11-2v18 M15 9h5v12 M2 21h20 M8 8h3 M8 12h3 M8 16h3',
  chart: 'M4 4v16h17 M9 15v-5 M14 15V5 M19 15v-3',
  check: 'm4 12 5 5L20 6'
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}

export function Brand() {
  return <div className="brand">
    <img src="/assets/tenant.svg" width="32" height="32" alt="" />
    <span>Jornada<b>365</b></span>
    <span className="brand-product">Tenant</span>
  </div>;
}
