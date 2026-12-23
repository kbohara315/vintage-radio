const icons = {
  power: 'M12 2v10 M6 5.5a9 9 0 1 0 12 0',
  previous: 'M5 5v14 M19 5 8 12l11 7z',
  next: 'M19 5v14 M5 5l11 7-11 7z',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18',
  stations: 'M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3z M9 2v17 M15 5v17',
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  star: 'M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z',
  share: 'M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8',
  timer: 'M12 8v5l3 2M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 1h6',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M19 5l-1.4 1.4M6.4 17.6 5 19',
}

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}
