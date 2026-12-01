// Own icon set (no emoji). 24x24 viewBox, drawn with currentColor.
const P: Record<string, string> = {
  coin: '<circle cx="12" cy="12" r="9" fill="#ffc928" stroke="#b07a00" stroke-width="2"/><path d="M12 7v10M9.5 9.5h4a1.8 1.8 0 010 3.6h-3a1.8 1.8 0 000 3.6h4" stroke="#8a5a00" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  hammer: '<path d="M4 20l9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M11 5l4-2 6 6-2 4-3-3-3 1-3-3 1-3z" fill="currentColor"/>',
  cart: '<path d="M3 4h3l2.4 10.5h9.6L20 7H7" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linejoin="round" stroke-linecap="round"/><circle cx="9.5" cy="19" r="1.8" fill="currentColor"/><circle cx="17" cy="19" r="1.8" fill="currentColor"/>',
  paw: '<ellipse cx="12" cy="15.5" rx="4.5" ry="3.8" fill="currentColor"/><circle cx="6.5" cy="10.5" r="2" fill="currentColor"/><circle cx="17.5" cy="10.5" r="2" fill="currentColor"/><circle cx="9.5" cy="6.5" r="2" fill="currentColor"/><circle cx="14.5" cy="6.5" r="2" fill="currentColor"/>',
  gear: '<path d="M12 2.5l2 2.3 3-.6.9 2.9 2.8 1.2-.9 2.9 1.7 2.5-2.3 2 .3 3-3 .6-1.3 2.7-2.8-1.2L9.6 21l-1.3-2.7-3-.6.3-3-2.3-2 1.7-2.5-.9-2.9 2.8-1.2.9-2.9 3 .6z" fill="currentColor"/><circle cx="12" cy="12" r="3.3" fill="#fff"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1.5" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.5" fill="currentColor"/>',
  undo: '<path d="M9 7H4V2" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 7A8 8 0 1112 20" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
  mirror: '<path d="M12 3v18" stroke="currentColor" stroke-width="2" stroke-dasharray="2.5 2"/><path d="M9 6L3 18h6z" fill="currentColor"/><path d="M15 6l6 12h-6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  eraser: '<path d="M14.5 3.5l6 6-9.5 9.5H6l-3-3z" fill="currentColor"/><path d="M11 19h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8.5 9.5l6 6" stroke="#fff" stroke-width="1.6"/>',
  rotate: '<path d="M20 12a8 8 0 11-2.4-5.7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M19 2.5v5h-5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  palette: '<path d="M12 3a9 9 0 100 18c1.3 0 1.8-1 1.3-2-.6-1.2.2-2.5 1.6-2.5H17a4 4 0 004-4C21 7 17 3 12 3z" fill="currentColor"/><circle cx="7.5" cy="11" r="1.5" fill="#ffd34d"/><circle cx="10.5" cy="7" r="1.5" fill="#e5533d"/><circle cx="15.5" cy="7.5" r="1.5" fill="#47b6e6"/>',
  rocket: '<path d="M12 2.5c3.5 2.5 5 6.5 4.2 11.5H7.8C7 9 8.5 5 12 2.5z" fill="currentColor"/><path d="M7.8 11L4.5 15l3.5.5M16.2 11l3.3 4-3.5.5" fill="currentColor"/><path d="M10 15.5l2 5 2-5z" fill="#ff9a3c"/><circle cx="12" cy="8.5" r="1.7" fill="#fff"/>',
  heart: '<path d="M12 20.5S3.5 15 3.5 9a4.5 4.5 0 018.5-2 4.5 4.5 0 018.5 2c0 6-8.5 11.5-8.5 11.5z" fill="currentColor"/>',
  chest: '<rect x="3" y="10" width="18" height="10" rx="1.5" fill="#c98a4b" stroke="#6b4423" stroke-width="1.6"/><path d="M3 10c0-4 4-6 9-6s9 2 9 6z" fill="#e0a86a" stroke="#6b4423" stroke-width="1.6"/><rect x="10.3" y="9" width="3.4" height="4.5" rx="0.8" fill="#ffc928" stroke="#6b4423" stroke-width="1.2"/>',
  crate: '<rect x="3.5" y="5" width="17" height="15" rx="1.5" fill="#c98a4b" stroke="#6b4423" stroke-width="1.6"/><path d="M3.5 10h17M3.5 15h17M5 5.5l14 14" stroke="#6b4423" stroke-width="1.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>',
  left: '<path d="M15 4l-8 8 8 8" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  right: '<path d="M9 4l8 8-8 8" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10.5V8a4 4 0 018 0v2.5" stroke="currentColor" stroke-width="2.4" fill="none"/>',
  seat: '<path d="M7 4v9h10" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M6 13h12v3H6z" fill="currentColor"/><path d="M8 16v4M16 16v4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  map: '<path d="M3 6l6-2.5 6 2.5 6-2.5v14.5L15 20.5 9 18l-6 2.5z" fill="currentColor"/><path d="M9 3.5V18M15 6v14.5" stroke="#fff" stroke-width="1.4"/>',
  wave: '<path d="M2 14c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M2 19c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".55"/><path d="M12 3v6M9 6l3 3 3-3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  minus: '<path d="M5 12h14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  ad: '<rect x="2.5" y="5" width="19" height="13" rx="2.5" fill="currentColor"/><path d="M10 8.5v6l5-3z" fill="#fff"/><path d="M8 21h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  dots: '<circle cx="5" cy="12" r="2.4" fill="currentColor"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><circle cx="19" cy="12" r="2.4" fill="currentColor"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  speaker_off: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  hand: '<path d="M9 11V4.5a1.6 1.6 0 013.2 0V10l.1-1.6a1.6 1.6 0 013.1.1l.1 1.7.2-1a1.5 1.5 0 013 .3V15c0 3.5-2.5 6-6 6h-1.5c-2.2 0-3.6-1-4.8-2.8L3.8 14a1.7 1.7 0 012.7-2z" fill="#fff" stroke="#1d3557" stroke-width="1.6" stroke-linejoin="round"/>',
  star: '<path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill="currentColor"/>',
  save: '<path d="M4 4h12.5L20 7.5V20H4z" fill="currentColor"/><rect x="7" y="4" width="8" height="5" fill="#fff"/><rect x="7" y="13" width="10" height="5" rx="1" fill="#fff"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 014.5 5H9l2 2.5h8.5A1.5 1.5 0 0121 9v9.5a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 18.5z" fill="currentColor"/>',
  trash: '<path d="M5 7h14l-1.2 13H6.2z" fill="currentColor"/><path d="M3.5 7h17M9 4h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  check: '<path d="M4.5 12.5l5 5 10-11" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  anchor: '<circle cx="12" cy="5" r="2.2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 7.2V20M7.5 11h9M4 13a8 8 0 0016 0" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
  flag: '<path d="M5 21V3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M6 4h12l-3 4 3 4H6z" fill="currentColor"/>',
}

export function icon(name: string, cls = 'ic') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? ''}</svg>`
}

/** Small coloured swatch icon for a block type. */
export function blockIcon(color: number, kind: string) {
  const c = '#' + color.toString(16).padStart(6, '0')
  const shapes: Record<string, string> = {
    plank: `<rect x="3" y="11" width="18" height="8" rx="2" fill="${c}" stroke="#0003" stroke-width="1.5"/>`,
    seat: `<rect x="4" y="12" width="16" height="7" rx="2" fill="${c}"/><rect x="15" y="4" width="5" height="10" rx="2" fill="${c}"/>`,
    rudder: `<path d="M12 3v12" stroke="#8a5a2b" stroke-width="2.4"/><rect x="9" y="13" width="6" height="8" rx="1.5" fill="${c}"/>`,
    motor: `<rect x="4" y="5" width="14" height="11" rx="3" fill="${c}"/><path d="M11 16v4M7 20h8" stroke="#5b6270" stroke-width="2.4" stroke-linecap="round"/>`,
    rocket: `<path d="M12 2.5c3.5 2.5 5 6.5 4.2 11.5H7.8C7 9 8.5 5 12 2.5z" fill="${c}"/><path d="M10 15l2 5 2-5z" fill="#e5533d"/>`,
    balloon: `<ellipse cx="12" cy="9" rx="6" ry="7" fill="${c}"/><path d="M12 16v6" stroke="#666" stroke-width="1.4"/>`,
    cannon: `<rect x="3" y="15" width="14" height="5" rx="1.5" fill="#8a5a2b"/><path d="M5 15l12-7 2 3.5-11 6z" fill="${c}"/><circle cx="8" cy="20" r="2.4" fill="#6b4423"/>`,
    cage: `<rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="${c}" stroke-width="2"/><path d="M8 4v16M12 4v16M16 4v16" stroke="${c}" stroke-width="2"/>`,
    shield: `<path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z" fill="${c}"/><path d="M9 12l2 2 4-4" stroke="#fff" stroke-width="2" fill="none"/>`,
    magnet: `<path d="M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4z" fill="${c}"/><rect x="6" y="3" width="4" height="3" fill="#ddd"/><rect x="14" y="3" width="4" height="3" fill="#ddd"/>`,
  }
  const body = shapes[kind] ?? `<rect x="3.5" y="3.5" width="17" height="17" rx="${kind === 'foam' || kind === 'rubber' ? 6 : 3}" fill="${c}" stroke="#0003" stroke-width="1.5"/>`
  return `<svg class="bic" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`
}
