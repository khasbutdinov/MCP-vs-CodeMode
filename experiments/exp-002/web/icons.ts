const paths = {
  brand: '<path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  book: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14"/>',
  chat: '<path d="M8 18H6l-4 3V7a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8ZM7 9h10M7 13h6"/>',
  play: '<path d="M6 4.5q0-2 2-1l12 7q2 1.5 0 3l-12 7q-2 1-2-1Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  prev: '<path d="M6 5v14M18 5l-9 7 9 7Z"/>',
  next: '<path d="M18 5v14M6 5l9 7-9 7Z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-1.5 6M20 5v6h-6"/>',
  check: '<path d="m5 12 4.5 4.5L19 7" stroke-width="2.6"/>',
  activity: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  braces:
    '<path d="M9 3H7a2 2 0 0 0-2 2v4q0 3-3 3 3 0 3 3v4a2 2 0 0 0 2 2h2M15 3h2a2 2 0 0 1 2 2v4q0 3 3 3-3 0-3 3v4a2 2 0 0 1-2 2h-2"/>',
  bars: '<path d="M4 20V9m8 11V4m8 16v-7" stroke-width="3"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  bot: '<rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 7V3H9M9 12v3m6-3v3M2 12v3m20-3v3"/>',
  team: '<circle cx="12" cy="5" r="3"/><rect x="2" y="15" width="6" height="6" rx="1.5"/><rect x="16" y="15" width="6" height="6" rx="1.5"/><path d="M12 8v3m7 4v-4H5v4"/>',
  server:
    '<rect x="3" y="3" width="18" height="7.5" rx="2"/><rect x="3" y="13.5" width="18" height="7.5" rx="2"/><path d="M7 7h1m-1 10h1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stripe:
    '<rect x="1" y="1" width="22" height="22" fill="#675bfd" rx="6" stroke="none"/><path stroke="none" fill="white" d="M16 6.4a12 12 0 0 0-4-.8c-3.3 0-5.1 1.7-5.1 4.2 0 4.1 6.1 3.6 6.1 5.1 0 .6-.5.9-1.4.9a11 11 0 0 1-4.5-1.4v3a10 10 0 0 0 4.5 1c3.3 0 5.4-1.6 5.4-4.2 0-4.5-6.2-3.9-6.2-5.2 0-.5.4-.8 1.3-.8 1.2 0 2.8.4 3.9 1z"/>',
  linear:
    '<circle cx="12" cy="12" r="10.8" fill="#22232b" stroke="none"/><path stroke="#fff" stroke-width="1.55" d="M4.1 3.8l16.1 16.1M1.8 7.1l15.1 15.1M.5 11.3l12 12"/>',
  slack:
    '<g stroke-width="4.5"><path stroke="#36c5f0" d="M3.5 9h5.7m0-5.5h-.1"/><path stroke="#2eb67d" d="M15 3.5v5.6m5.6-.1v.1"/><path stroke="#ecb22e" d="M20.5 15H15m0 5.5h.1"/><path stroke="#e01e5a" d="M9 20.5V15m-5.5 0v-.1"/></g>',
  github:
    '<path fill="#20232a" stroke="none" d="M12 1a11 11 0 0 0-3.5 21.4c.6.1.8-.2.8-.5v-2c-3 .7-3.7-1.2-3.7-1.2-.5-1.2-1.2-1.6-1.2-1.6-1-.7.1-.7.1-.7 1 .1 1.6 1.1 1.6 1.1 1 1.7 2.5 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.5-.3-5.1-1.2-5.1-5.5 0-1.2.4-2.2 1.1-3-.1-.3-.5-1.4.1-3 0 0 .9-.3 3.1 1.1a11 11 0 0 1 5.6 0c2.1-1.4 3.1-1.1 3.1-1.1.6 1.6.2 2.7.1 3 .7.8 1.1 1.8 1.1 3 0 4.3-2.6 5.2-5.1 5.5.4.4.8 1 .8 2.1v2.9c0 .3.2.6.8.5A11 11 0 0 0 12 1"/>',
  telemetry:
    '<rect x="1" y="1" width="22" height="22" fill="#ef8038" rx="6" stroke="none"/><path stroke="white" d="M4 12h4l2-6 4 12 2-6h4"/>',
};
export function icon(key: string, size = 18) {
  return `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[key as keyof typeof paths]}</svg>`;
}
