// Small line icons, drawn with the text colour. icon("close") gives the SVG; iconButton() a button that shows only
// the icon, with its name as the tooltip and for screen readers.
const PATHS = {
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  up: `<path d="M6 15l6-6 6 6"/>`,
  down: `<path d="M6 9l6 6 6-6"/>`,
  share: `<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>`,
  download: `<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>`,
  upload: `<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>`,
  goal: `<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>`,
  compose: `<path d="M20 12.5V17a2 2 0 0 1-2 2H9l-5 3V7a2 2 0 0 1 2-2h7"/><path d="M17.5 3.5l3 3L14 13h-3v-3z"/>`,
  library: `<path d="M5 4h3v16H5zM10 4h3v16h-3z"/><path d="M15.5 5.2l2.9-.8 3.6 14.6-2.9.8z"/>`,
  search: `<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  panel: `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>`,
  fold: `<path d="M6 17l5-5-5-5M13 17l5-5-5-5"/>`,
  expand: `<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>`,
  wider: `<path d="M9 6 3 12l6 6M3 12h18"/><path d="M21 5v14"/>`,
  narrower: `<path d="M13 6l6 6-6 6M3 12h16"/><path d="M21 5v14"/>`,
  copy: `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>`,
  retry: `<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>`,
  note: `<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/>`,
  listen: `<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>`,
  send: `<path d="M12 19V5M6 11l6-6 6 6"/>`,
  stop: `<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>`,
  edit: `<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>`,
  trash: `<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>`,
  play: `<path d="M8 5v14l11-7z" fill="currentColor"/>`,
  pause: `<path d="M8 5v14M16 5v14"/>`,
  history: `<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 5v4h4M12 8v4l3 2"/>`,
  // a paper's parts (paper/ready.js) and how each is coming along
  document: `<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>`,
  person: `<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>`,
  image: `<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>`,
  sparkle: `<path d="M12 3c.6 4.2 2.4 6 6.6 6.6C14.4 10.2 12.6 12 12 16.2 11.4 12 9.6 10.2 5.4 9.6 9.6 9 11.4 7.2 12 3z"/><path d="M18.5 15.5c.3 1.6 1 2.3 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.2 2.2-.9 2.5-2.5z"/>`,
  words: `<path d="M4 18 8 6l4 12M5.4 14h5.2"/><path d="M15 11.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM17.5 10v8"/>`,
  question: `<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>`,
  link: `<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`,
  check: `<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="m8 12.3 2.7 2.7L16.2 9.4" stroke="var(--on-ink, #fff)" stroke-width="2.2"/>`,
  clock: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r=".7" fill="currentColor"/>`,
  alert: `<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><circle cx="12" cy="16.5" r=".7" fill="currentColor"/>`,
  spinner: `<circle cx="12" cy="12" r="8.5" opacity=".22"/><path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5"/>`,
};

export const icon = (name, size = 16) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ""}</svg>`;

// attrs: extra HTML attributes as a string (id, data-..., class names go in `cls`)
export const iconButton = (name, label, { cls = "", attrs = "", size = 16 } = {}) =>
  `<button type="button" class="icon-button ${cls}" title="${label}" aria-label="${label}" ${attrs}>${icon(name, size)}</button>`;
