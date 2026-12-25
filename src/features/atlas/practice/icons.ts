/** Line icons on a 24-pixel grid. */

const P = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/>',
  star: '<path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.4"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4"/>',
  list: '<path d="M8.5 6H20M8.5 12H20M8.5 18H20M4.2 6h.01M4.2 12h.01M4.2 18h.01"/>',
  book: '<path d="M4 5.5h5.5A2.5 2.5 0 0 1 12 8v11a2 2 0 0 0-2-2H4zM20 5.5h-5.5A2.5 2.5 0 0 0 12 8v11a2 2 0 0 1 2-2h6z"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l.8 13h9.4l.8-13M10 10.5v5.5M14 10.5v5.5"/>',
  male: '<circle cx="10" cy="14" r="5.5"/><path d="M14 10l6-6M15 4h5v5"/>',
  female: '<circle cx="12" cy="9" r="5.5"/><path d="M12 14.5V22M8.5 18.5h7"/>',
  open: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 16v3.5h15V16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  again: '<path d="M19.5 9A8 8 0 0 0 5 8M4.5 15A8 8 0 0 0 19 16"/><path d="M19.8 4.5V9h-4.5M4.2 19.5V15h4.5"/>',
  reset: '<path d="M4.6 8.2A8.3 8.3 0 1 1 3.7 12"/><path d="M4.2 3.9v4.6h4.6"/>',
  caret: '<path d="M7 10l5 5 5-5"/>',
  next: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
  prev: '<path d="M15 5.5L8.5 12l6.5 6.5"/>',
  disk: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 14h16M16 16.6h.01"/>',
  select: '<path d="M5 4l14.5 6.2-6.1 2.2-2.4 6.1z"/>',
  hand: '<path d="M7.5 12.5V6.8a1.4 1.4 0 0 1 2.8 0V11V5.2a1.4 1.4 0 0 1 2.8 0V11V6.4a1.4 1.4 0 0 1 2.8 0V12V9a1.4 1.4 0 0 1 2.8 0v5.2c0 3.4-2.4 6-5.8 6-2.6 0-4.2-1-5.6-3.2L4.6 13a1.4 1.4 0 0 1 2.3-1.5z"/>',
  label: '<path d="M5 7V4.8h14V7M12 4.8V19M9 19.2h6"/>',
  note: '<path d="M12 4a8 8 0 1 1-3.7 15.1L4 20l.9-4.3A8 8 0 0 1 12 4z"/>',
  isolate: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M3.5 7V3.5H7M20.5 7V3.5H17M3.5 17v3.5H7M20.5 17v3.5H17"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff: '<path d="M3 9.5C4.8 12.4 8 14.5 12 14.5s7.2-2.1 9-5M12 14.5V18M6.6 13.2L4.8 16M17.4 13.2l1.8 2.8"/>',
  body: '<circle cx="12" cy="4.5" r="2"/><path d="M8 8.5h8l-1 6h-1.5L13 21h-2l-.5-6.5H9z"/>',
  xray: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M5 8.5c2.5 1.2 11.5 1.2 14 0M5 15.5c2.5-1.2 11.5-1.2 14 0"/>',
  film: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M16 3v18M4 8h4M4 13h4M4 18h4M16 8h4M16 13h4M16 18h4"/>',
  view: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  cut: '<path d="M6 10V6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4M6 14v4a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-4"/><path d="M2.5 12h19" stroke-dasharray="3 2.6"/>',
  send: '<path d="M12 19V5.5M6 11.5l6-6 6 6"/>',
  panels: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
} as const;

export type IconName = keyof typeof P;
export const icon = (name: IconName): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[name]}</svg>`;
