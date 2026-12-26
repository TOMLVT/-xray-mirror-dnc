/** Retro 2.5D & line icons on a 24-pixel grid (synced with MyDNC retro-ic style). */

interface RetroDef {
  vb: string;
  body: string;
}

/** Primary UI icons in the Retro 2.5D beveled-ink style (matching themeToggle & btnSettings). */
const RETRO: Partial<Record<IconName, RetroDef>> = {
  clock: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.2 3.1C17.2 3.1 21.1 7 21.1 12.1C21.1 17.2 17.2 21.1 12.1 21.1C7 21.1 3.1 17.2 3.1 12.1C3.1 7 7 3.1 12.2 3.1ZM11.7 5C7.9 5 4.9 8 4.9 11.7C4.9 15.5 7.9 18.4 11.7 18.4C15.5 18.4 18.4 15.5 18.4 11.7C18.4 8 15.5 5 11.7 5Z" fill="currentColor"/>' +
      '<path d="M11.8 7.3V12.1L15 13.9" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="11.8" cy="12.1" r="1.05" fill="currentColor"/>',
  },
  star: {
    vb: "1.6 1.6 20.8 20.8",
    body:
      '<path class="star-core" d="M12 4.3L14.4 9.1L19.6 9.9L15.8 13.6L16.7 18.8L12 16.3L7.3 18.8L8.2 13.6L4.4 9.9L9.6 9.1L12 4.3Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 2.9C12.6 2.9 13 3.2 13.2 3.6L15.5 8.2L20.5 9C21.4 9.1 21.8 10.2 21.1 10.9L17.5 14.5L18.4 19.6C18.5 20.5 17.5 21.2 16.7 20.8L12.1 18.4L7.5 20.8C6.7 21.2 5.7 20.5 5.9 19.6L6.7 14.5L3.1 10.9C2.4 10.2 2.8 9.1 3.7 9L8.7 8.2L11 3.6C11.2 3.2 11.6 2.9 12.1 2.9ZM11.8 6L10.1 9.4C9.9 9.7 9.6 9.9 9.3 10L5.6 10.5L8.2 13.1C8.5 13.4 8.6 13.7 8.5 14.1L7.9 17.7L11.2 16C11.5 15.8 11.9 15.8 12.2 16L15.5 17.7L14.9 14.1C14.8 13.7 15 13.4 15.2 13.1L17.8 10.5L14.2 10C13.8 9.9 13.5 9.7 13.4 9.4L11.8 6Z" fill="currentColor"/>',
  },
  book: {
    vb: "1.8 2 20.4 20",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.3 4.3H9.2C10.4 4.3 11.4 4.8 12.1 5.7C12.8 4.8 13.8 4.3 15 4.3H19.9C20.8 4.3 21.4 5 21.4 5.9V17.4C21.4 18.4 20.7 19.1 19.7 19.1H15.2C14.1 19.1 13.1 19.6 12.5 20.3C12.3 20.5 11.9 20.5 11.7 20.3C11.1 19.6 10.1 19.1 9 19.1H4.5C3.5 19.1 2.8 18.4 2.8 17.4V5.9C2.8 5 3.4 4.3 4.3 4.3ZM4.6 6V16.7H8.8C9.8 16.7 10.6 17 11.2 17.6V7.7C10.9 6.7 10 6 8.9 6H4.6ZM12.8 7.7V17.6C13.4 17 14.2 16.7 15.2 16.7H19.1V6H14.9C13.8 6 13.1 6.7 12.8 7.7Z" fill="currentColor"/>',
  },
  trash: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M9.7 2.9H14.5C15.4 2.9 16.1 3.6 16.1 4.5V5.5H19.6C20.2 5.5 20.7 6 20.7 6.6C20.7 7.2 20.2 7.7 19.6 7.7H18.9L18 19.1C17.9 20.3 16.9 21.2 15.7 21.2H8.5C7.3 21.2 6.3 20.3 6.2 19.1L5.3 7.7H4.6C4 7.7 3.5 7.2 3.5 6.6C3.5 6 4 5.5 4.6 5.5H8.1V4.5C8.1 3.6 8.8 2.9 9.7 2.9ZM9.8 4.6V5.5H14.2V4.6H9.8ZM7.1 7.7L7.9 18.4C7.9 18.7 8.2 18.9 8.5 18.9H15.1C15.5 18.9 15.8 18.6 15.8 18.3L16.6 7.7H7.1Z" fill="currentColor"/>' +
      '<path d="M10.1 10.6V16.1M13.9 10.6V16.1" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>',
  },
  grid: {
    vb: "2 2 20 20",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.6 3.1H9.7C10.6 3.1 11.3 3.8 11.3 4.7V9.8C11.3 10.7 10.6 11.4 9.7 11.4H4.6C3.7 11.4 3 10.7 3 9.8V4.7C3 3.8 3.7 3.1 4.6 3.1ZM4.7 4.7V9.2H9.2V4.7H4.7Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M14.4 3.1H19.5C20.4 3.1 21.1 3.8 21.1 4.7V9.8C21.1 10.7 20.4 11.4 19.5 11.4H14.4C13.5 11.4 12.8 10.7 12.8 9.8V4.7C12.8 3.8 13.5 3.1 14.4 3.1ZM14.5 4.7V9.2H19V4.7H14.5Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.6 12.8H9.7C10.6 12.8 11.3 13.5 11.3 14.4V19.5C11.3 20.4 10.6 21.1 9.7 21.1H4.6C3.7 21.1 3 20.4 3 19.5V14.4C3 13.5 3.7 12.8 4.6 12.8ZM4.7 14.4V18.9H9.2V14.4H4.7Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M14.4 12.8H19.5C20.4 12.8 21.1 13.5 21.1 14.4V19.5C21.1 20.4 20.4 21.1 19.5 21.1H14.4C13.5 21.1 12.8 20.4 12.8 19.5V14.4C12.8 13.5 13.5 12.8 14.4 12.8ZM14.5 14.4V18.9H19V14.4H14.5Z" fill="currentColor"/>',
  },
  list: {
    vb: "2 2 20 20",
    body:
      '<rect x="3.2" y="4.2" width="3.5" height="3.5" rx="1.1" fill="currentColor"/>' +
      '<rect x="8.6" y="4.7" width="12.2" height="2.7" rx="1.35" fill="currentColor"/>' +
      '<rect x="3.2" y="10.3" width="3.5" height="3.5" rx="1.1" fill="currentColor"/>' +
      '<rect x="8.6" y="10.8" width="12.2" height="2.7" rx="1.35" fill="currentColor"/>' +
      '<rect x="3.2" y="16.4" width="3.5" height="3.5" rx="1.1" fill="currentColor"/>' +
      '<rect x="8.6" y="16.9" width="12.2" height="2.7" rx="1.35" fill="currentColor"/>',
  },
  body: {
    vb: "1.8 1.5 20.4 21",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 2.2C13.8 2.2 15.1 3.5 15.1 5.1C15.1 6.7 13.8 8 12.1 8C10.5 8 9.2 6.7 9.2 5.1C9.2 3.5 10.5 2.2 12.1 2.2ZM11.8 3.7C11.1 3.7 10.6 4.2 10.6 4.9C10.6 5.6 11.1 6.1 11.8 6.1C12.5 6.1 13 5.6 13 4.9C13 4.2 12.5 3.7 11.8 3.7Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M8.6 8.8H15.6C16.7 8.8 17.5 9.8 17.3 10.9L16.3 15.4C16.1 16.1 15.5 16.6 14.8 16.6H14.4L14 21.1C13.9 21.7 13.4 22.1 12.8 22.1H11.4C10.8 22.1 10.3 21.7 10.2 21.1L9.8 16.6H9.4C8.7 16.6 8.1 16.1 7.9 15.4L6.9 10.9C6.7 9.8 7.5 8.8 8.6 8.8ZM8.8 10.5L9.5 14.4H11.2L11.6 19.7H12.3L12.7 14.4H14.3L15 10.5H8.8Z" fill="currentColor"/>',
  },
  inBody: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 4.6C13.3 4.6 14.3 5.6 14.3 6.8C14.3 8 13.3 8.9 12.1 8.9C10.9 8.9 9.9 8 9.9 6.8C9.9 5.6 10.9 4.6 12.1 4.6ZM11.9 5.8C11.4 5.8 11.1 6.2 11.1 6.6C11.1 7 11.4 7.4 11.9 7.4C12.3 7.4 12.7 7 12.7 6.6C12.7 6.2 12.3 5.8 11.9 5.8Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M9.3 9.6H14.9C15.8 9.6 16.4 10.4 16.2 11.3L15.4 14.8C15.3 15.3 14.8 15.7 14.2 15.7H13.9L13.6 18.8C13.5 19.3 13.1 19.7 12.6 19.7H11.6C11.1 19.7 10.7 19.3 10.6 18.8L10.3 15.7H10C9.4 15.7 8.9 15.3 8.8 14.8L8 11.3C7.8 10.4 8.4 9.6 9.3 9.6ZM9.7 11.1L10.2 13.8H11.5L11.8 17.5H12.2L12.5 13.8H13.7L14.2 11.1H9.7Z" fill="currentColor"/>' +
      '<path d="M3.4 7.6V4.2C3.4 3.8 3.8 3.4 4.2 3.4H7.6M20.6 7.6V4.2C20.6 3.8 20.2 3.4 19.8 3.4H16.4M3.4 16.4V19.8C3.4 20.2 3.8 20.6 4.2 20.6H7.6M20.6 16.4V19.8C20.6 20.2 20.2 20.6 19.8 20.6H16.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  xray: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.2 3C17.2 3 21.1 6.9 21.1 12.1C21.1 17.2 17.2 21.1 12.1 21.1C7 21.1 3.1 17.2 3.1 12.1C3.1 6.9 7 3 12.2 3ZM11.7 4.9C7.9 4.9 4.9 7.9 4.9 11.7C4.9 15.5 7.9 18.4 11.7 18.4C15.5 18.4 18.4 15.5 18.4 11.7C18.4 7.9 15.5 4.9 11.7 4.9Z" fill="currentColor"/>' +
      '<path d="M12 4.3V19.4M5.4 8.6C7.9 9.8 16.1 9.8 18.6 8.6M5.4 15.4C7.9 14.2 16.1 14.2 18.6 15.4" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>',
  },
  film: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M5.7 2.8H18.5C19.8 2.8 20.9 3.9 20.9 5.2V19C20.9 20.3 19.8 21.4 18.5 21.4H5.7C4.4 21.4 3.3 20.3 3.3 19V5.2C3.3 3.9 4.4 2.8 5.7 2.8ZM5.1 4.6V7.2H7.2V4.6H5.1ZM5.1 9V11.8H7.2V9H5.1ZM5.1 13.6V16.4H7.2V13.6H5.1ZM5.1 18.2V19.2H7.2V18.2H5.1ZM8.9 4.6V19.1H14.6V4.6H8.9ZM16.3 4.6V7.2H18.6V4.6H16.3ZM16.3 9V11.8H18.6V9H16.3ZM16.3 13.6V16.4H18.6V13.6H16.3ZM16.3 18.2V19.2H18.6V18.2H16.3Z" fill="currentColor"/>',
  },
  board: {
    vb: "1.8 2.5 20.4 19",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M5.6 3.9H18.6C20 3.9 21.2 5.1 21.2 6.5V17.6C21.2 19 20 20.2 18.6 20.2H5.6C4.2 20.2 3 19 3 17.6V6.5C3 5.1 4.2 3.9 5.6 3.9ZM4.8 6.4V17.1C4.8 17.7 5.3 18.2 5.9 18.2H17.8C18.4 18.2 18.9 17.7 18.9 17.1V6.4C18.9 5.8 18.4 5.4 17.8 5.4H5.9C5.3 5.4 4.8 5.8 4.8 6.4Z" fill="currentColor"/>' +
      '<path d="M11.9 8.7V14.9M8.8 11.8H15" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  },
  library: {
    vb: "2 2 20 20",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.6 3.1H9.7C10.6 3.1 11.3 3.8 11.3 4.7V9.8C11.3 10.7 10.6 11.4 9.7 11.4H4.6C3.7 11.4 3 10.7 3 9.8V4.7C3 3.8 3.7 3.1 4.6 3.1ZM4.7 4.7V9.2H9.2V4.7H4.7Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M14.4 3.1H19.5C20.4 3.1 21.1 3.8 21.1 4.7V9.8C21.1 10.7 20.4 11.4 19.5 11.4H14.4C13.5 11.4 12.8 10.7 12.8 9.8V4.7C12.8 3.8 13.5 3.1 14.4 3.1ZM14.5 4.7V9.2H19V4.7H14.5Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.6 12.8H9.7C10.6 12.8 11.3 13.5 11.3 14.4V19.5C11.3 20.4 10.6 21.1 9.7 21.1H4.6C3.7 21.1 3 20.4 3 19.5V14.4C3 13.5 3.7 12.8 4.6 12.8ZM4.7 14.4V18.9H9.2V14.4H4.7Z" fill="currentColor"/>' +
      '<path d="M17 13.4V20.4M13.5 16.9H20.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  },
  male: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M10.1 8.1C13.5 8.1 16.2 10.8 16.2 14.2C16.2 17.6 13.5 20.3 10.1 20.3C6.7 20.3 4 17.6 4 14.2C4 10.8 6.7 8.1 10.1 8.1ZM9.8 9.9C7.5 9.9 5.8 11.6 5.8 13.9C5.8 16.1 7.5 17.9 9.8 17.9C12 17.9 13.8 16.1 13.8 13.9C13.8 11.6 12 9.9 9.8 9.9Z" fill="currentColor"/>' +
      '<path d="M14.1 10L19.6 4.5M14.9 4.5H19.6V9.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  female: {
    vb: "1.8 1.6 20.4 20.8",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 2.9C15.5 2.9 18.2 5.6 18.2 9C18.2 12.4 15.5 15.1 12.1 15.1C8.7 15.1 6 12.4 6 9C6 5.6 8.7 2.9 12.1 2.9ZM11.8 4.7C9.6 4.7 7.8 6.5 7.8 8.7C7.8 10.9 9.6 12.7 11.8 12.7C14 12.7 15.8 10.9 15.8 8.7C15.8 6.5 14 4.7 11.8 4.7Z" fill="currentColor"/>' +
      '<path d="M12 14.6V21.5M8.7 18.2H15.3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  },
  note: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 3.2C17 3.2 20.9 7 20.9 11.9C20.9 16.8 17 20.7 12.1 20.7C10.6 20.7 9.2 20.3 8 19.7L4.1 20.8C3.5 21 3 20.5 3.2 19.9L4.3 16C3.7 14.8 3.3 13.4 3.3 11.9C3.3 7 7.2 3.2 12.1 3.2ZM11.8 5C8 5 5.1 7.9 5.1 11.6C5.1 13 5.5 14.2 6.2 15.3L5.6 17.8L8.1 17.2C9.2 17.9 10.4 18.2 11.8 18.2C15.6 18.2 18.5 15.4 18.5 11.6C18.5 7.9 15.6 5 11.8 5Z" fill="currentColor"/>',
  },
  view: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12 2.4L20.6 7.2V16.8L12 21.6L3.4 16.8V7.2L12 2.4ZM12 4.5L5.8 7.9L12 11.3L18.2 7.9L12 4.5ZM5.2 9.5V15.7L11.1 19V12.8L5.2 9.5ZM12.9 12.8V19L18.5 15.8V9.6L12.9 12.8Z" fill="currentColor"/>',
  },
  cut: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path d="M5.4 9.7V6C5.4 4.2 6.8 2.8 8.6 2.8H15.4C17.2 2.8 18.6 4.2 18.6 6V9.7H16.5V5.8C16.5 5.1 15.9 4.5 15.2 4.5H8.6C7.8 4.5 7.2 5.1 7.2 5.8V9.7H5.4Z" fill="currentColor"/>' +
      '<path d="M5.4 14.3H7.2V17.7C7.2 18.4 7.8 19 8.6 19H15.2C15.9 19 16.5 18.4 16.5 17.7V14.3H18.6V18.2C18.6 20 17.2 21.3 15.4 21.3H8.6C6.8 21.3 5.4 20 5.4 18.2V14.3Z" fill="currentColor"/>' +
      '<path d="M2.6 12H21.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-dasharray="3.2 2.6"/>',
  },
  isolate: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M9.1 7.4H15.1C16 7.4 16.8 8.2 16.8 9.1V15.1C16.8 16 16 16.8 15.1 16.8H9.1C8.2 16.8 7.4 16 7.4 15.1V9.1C7.4 8.2 8.2 7.4 9.1 7.4ZM9.1 9V14.6H14.6V9H9.1Z" fill="currentColor"/>' +
      '<path d="M3.4 7.4V4.2C3.4 3.8 3.8 3.4 4.2 3.4H7.4M20.6 7.4V4.2C20.6 3.8 20.2 3.4 19.8 3.4H16.6M3.4 16.6V19.8C3.4 20.2 3.8 20.6 4.2 20.6H7.4M20.6 16.6V19.8C20.6 20.2 20.2 20.6 19.8 20.6H16.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  select: {
    vb: "2 2 20 20",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.6 3.2C5 2.9 5.5 2.9 6 3.1L19.9 9.2C20.9 9.6 20.9 11 19.8 11.4L14 13.6L11.7 19.5C11.3 20.5 9.9 20.5 9.5 19.5L4.1 4.8C3.9 4.2 4.1 3.5 4.6 3.2ZM6.4 5.5L10.3 16.3L11.9 12.1C12 11.8 12.3 11.6 12.6 11.5L16.7 10L6.4 5.5Z" fill="currentColor"/>',
  },
  panels: {
    vb: "2 2.5 20 19",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M5.2 4H18.4C19.8 4 21 5.2 21 6.6V17.4C21 19 19.7 20.3 18.1 20.3H5.5C4.1 20.3 3 19.2 3 17.8V6.2C3 5 4 4 5.2 4ZM4.7 6.3V17.3C4.7 17.9 5.2 18.3 5.8 18.3H8.6V5.6H5.6C5.1 5.6 4.7 5.9 4.7 6.3ZM10.3 5.6V18.3H17.6C18.3 18.3 18.8 17.8 18.8 17.1V6.6C18.8 6 18.3 5.6 17.7 5.6H10.3Z" fill="currentColor"/>',
  },
  lock: {
    vb: "2 1.8 20 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 3.4C14.7 3.4 16.7 5.4 16.7 8V9.8H17.2C18.5 9.8 19.6 10.9 19.6 12.2V18.4C19.6 19.7 18.5 20.8 17.2 20.8H7C5.7 20.8 4.6 19.7 4.6 18.4V12.2C4.6 10.9 5.7 9.8 7 9.8H7.5V8C7.5 5.4 9.5 3.4 12.1 3.4ZM12.1 5.2C10.5 5.2 9.3 6.4 9.3 8V9.8H14.8V8C14.8 6.4 13.6 5.2 12.1 5.2ZM6.4 12.2V18C6.4 18.4 6.7 18.7 7.1 18.7H16.5C17 18.7 17.3 18.4 17.3 18V12.2C17.3 11.8 17 11.5 16.5 11.5H7.1C6.7 11.5 6.4 11.8 6.4 12.2Z" fill="currentColor"/>',
  },
  unlock: {
    vb: "2 1.8 20 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M7 9.8H17.2C18.5 9.8 19.6 10.9 19.6 12.2V18.4C19.6 19.7 18.5 20.8 17.2 20.8H7C5.7 20.8 4.6 19.7 4.6 18.4V12.2C4.6 10.9 5.7 9.8 7 9.8ZM6.4 12.2V18C6.4 18.4 6.7 18.7 7.1 18.7H16.5C17 18.7 17.3 18.4 17.3 18V12.2C17.3 11.8 17 11.5 16.5 11.5H7.1C6.7 11.5 6.4 11.8 6.4 12.2Z" fill="currentColor"/>' +
      '<path d="M8.5 10.1V7.9C8.5 5.9 10.1 4.3 12.1 4.3C13.6 4.3 14.9 5.2 15.4 6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  },
  eye: {
    vb: "1.6 3 20.8 18",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 5.2C17.1 5.2 20.9 9.2 21.8 11.2C22 11.7 22 12.3 21.8 12.8C20.9 14.8 17.1 18.9 12.1 18.9C7.1 18.9 3.3 14.8 2.4 12.8C2.2 12.3 2.2 11.7 2.4 11.2C3.3 9.2 7.1 5.2 12.1 5.2ZM11.9 7C8 7 5 9.9 4.2 11.9C5 13.8 8 16.6 11.9 16.6C15.8 16.6 18.8 13.8 19.6 11.9C18.8 9.9 15.8 7 11.9 7Z" fill="currentColor"/>' +
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M12.1 8.8C13.9 8.8 15.3 10.2 15.3 12C15.3 13.8 13.9 15.2 12.1 15.2C10.3 15.2 8.9 13.8 8.9 12C8.9 10.2 10.3 8.8 12.1 8.8ZM11.8 10.4C11 10.4 10.4 11 10.4 11.8C10.4 12.6 11 13.2 11.8 13.2C12.6 13.2 13.2 12.6 13.2 11.8C13.2 11 12.6 10.4 11.8 10.4Z" fill="currentColor"/>',
  },
  organ: {
    vb: "1.8 1.8 20.4 20.4",
    body:
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M8.3 3.7C10.1 3.7 11.4 4.6 12.1 5.8C12.8 4.6 14.1 3.7 15.9 3.7C19 3.7 21.3 6.2 21.3 9.4C21.3 15.1 14 19.9 12.7 20.7C12.3 20.9 11.9 20.9 11.5 20.7C10.2 19.9 2.9 15.1 2.9 9.4C2.9 6.2 5.2 3.7 8.3 3.7ZM8.3 5.5C6.2 5.5 4.7 7.1 4.7 9.2C4.7 13.3 9.7 17.1 11.8 18.4C13.9 17.1 18.9 13.3 18.9 9.2C18.9 7.1 17.4 5.5 15.3 5.5C13.9 5.5 12.8 6.4 12.4 7.7C12.3 8.1 11.7 8.1 11.5 7.7C11 6.4 9.8 5.5 8.3 5.5Z" fill="currentColor"/>',
  },
};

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
  frame: '<path d="M8 3.5v17M16 3.5v17M3.5 8h17M3.5 16h17"/>',
  flow: '<circle cx="5.5" cy="17.5" r="2.2"/><path d="M7.7 17.5C12.5 17.5 11.5 6.5 16.3 6.5h2.4"/><path d="M16 3.8l3.2 2.7-3.2 2.7"/>',
  flowCurved: '<path d="M4.5 17.5C11.5 17.5 12.5 6.5 19.5 6.5"/><path d="M16.5 3.8l3.2 2.7-3.2 2.7"/>',
  flowElbow: '<path d="M4.5 17.5h6a1.5 1.5 0 0 0 1.5-1.5V8a1.5 1.5 0 0 1 1.5-1.5h6"/><path d="M16.5 3.8l3.2 2.7-3.2 2.7"/>',
  flowStraight: '<path d="M5 18L19 6"/><path d="M15.2 5.6l4 .3-.5 4"/>',
  flowFlip: '<path d="M17 4.5l3 3-3 3M4 7.5h16M7 19.5l-3-3 3-3M20 16.5H4"/>',
  label: '<path d="M5 7V4.8h14V7M12 4.8V19M9 19.2h6"/>',
  note: '<path d="M12 4a8 8 0 1 1-3.7 15.1L4 20l.9-4.3A8 8 0 0 1 12 4z"/>',
  isolate: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M3.5 7V3.5H7M20.5 7V3.5H17M3.5 17v3.5H7M20.5 17v3.5H17"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff: '<path d="M3 9.5C4.8 12.4 8 14.5 12 14.5s7.2-2.1 9-5M12 14.5V18M6.6 13.2L4.8 16M17.4 13.2l1.8 2.8"/>',
  body: '<circle cx="12" cy="4.5" r="2"/><path d="M8 8.5h8l-1 6h-1.5L13 21h-2l-.5-6.5H9z"/>',
  inBody: '<circle cx="12" cy="6.6" r="1.6"/><path d="M9 10h6l-.8 4.2h-1l-.4 4h-1.6l-.4-4h-1z"/><path d="M3.5 7.5v-4h4M20.5 7.5v-4h-4M3.5 16.5v4h4M20.5 16.5v4h-4"/>',
  xray: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M5 8.5c2.5 1.2 11.5 1.2 14 0M5 15.5c2.5-1.2 11.5-1.2 14 0"/>',
  film: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M16 3v18M4 8h4M4 13h4M4 18h4M16 8h4M16 13h4M16 18h4"/>',
  view: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  cut: '<path d="M6 10V6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4M6 14v4a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-4"/><path d="M2.5 12h19" stroke-dasharray="3 2.6"/>',
  send: '<path d="M12 19V5.5M6 11.5l6-6 6 6"/>',
  panels: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  organ: '<path d="M12 20.5S3.5 15.6 3.5 9.4A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.5 2.4c0 6.2-8.5 11.1-8.5 11.1z"/>',
  text: '<path d="M5 7V4.8h14V7M12 4.8V19M9 19.2h6"/>',
  board: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12 9v6M9 12h6"/>',
  library: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><path d="M17 13.5v7M13.5 17h7"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  unlock: '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2"/>',
  names: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h6.8a2 2 0 0 1 1.4.6l5.3 5.6a1.2 1.2 0 0 1 0 1.6l-5.3 5.6a2 2 0 0 1-1.4.6H6.5A2.5 2.5 0 0 1 4 16.5z"/><path d="M8.5 12h.01"/>',
  apart: '<path d="M9.5 9.5L4 4M4 8.5V4h4.5M14.5 14.5L20 20M20 15.5V20h-4.5M14.5 9.5L20 4M15.5 4H20v4.5M9.5 14.5L4 20M8.5 20H4v-4.5"/>',
  collapse: '<path d="M4 4l5.5 5.5M5 9.5h4.5V5M20 20l-5.5-5.5M19 14.5h-4.5V19M20 4l-5.5 5.5M14.5 5v4.5H19M4 20l5.5-5.5M9.5 19v-4.5H5"/>',
  tidy: '<rect x="4" y="4" width="4" height="4" rx="1"/><rect x="4" y="16" width="4" height="4" rx="1"/><rect x="16" y="4" width="4" height="4" rx="1"/><rect x="16" y="16" width="4" height="4" rx="1"/><rect x="10" y="10" width="4" height="4" rx="1"/>',
  scale: '<path d="M4 17.5h16M4 14v7M20 14v7"/><rect x="5" y="4" width="4" height="7" rx="1"/><rect x="12" y="4" width="7" height="7" rx="1"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  alLeft: '<path d="M4 4v16"/><rect x="7" y="6" width="13" height="4" rx="1"/><rect x="7" y="14" width="8" height="4" rx="1"/>',
  alCenter: '<path d="M12 4v2M12 10v4M12 18v2"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
  alRight: '<path d="M20 4v16"/><rect x="4" y="6" width="13" height="4" rx="1"/><rect x="9" y="14" width="8" height="4" rx="1"/>',
  alTop: '<path d="M4 4h16"/><rect x="6" y="7" width="4" height="13" rx="1"/><rect x="14" y="7" width="4" height="8" rx="1"/>',
  alMiddle: '<path d="M4 12h2M10 12h4M18 12h2"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
  alBottom: '<path d="M4 20h16"/><rect x="6" y="4" width="4" height="13" rx="1"/><rect x="14" y="9" width="4" height="8" rx="1"/>',
  gapX: '<path d="M4 4v16M20 4v16"/><rect x="10" y="7" width="4" height="10" rx="1"/>',
  gapY: '<path d="M4 4h16M4 20h16"/><rect x="7" y="10" width="10" height="4" rx="1"/>',
  front: '<rect x="8" y="8" width="8" height="8" rx="1.5" fill="currentColor"/><path d="M5.5 13.5V6A1.5 1.5 0 0 1 7 4.5h6.5M18.5 10.5V18a1.5 1.5 0 0 1-1.5 1.5h-6.5"/>',
  behind: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><rect x="3.5" y="3.5" width="6" height="6" rx="1.2" fill="currentColor"/><rect x="14.5" y="14.5" width="6" height="6" rx="1.2" fill="currentColor"/>',
} as const;

export type IconName = keyof typeof P;

export const icon = (name: IconName): string => {
  const retro = RETRO[name];
  if (retro) return `<svg class="retro-ic" viewBox="${retro.vb}" aria-hidden="true">${retro.body}</svg>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${P[name]}</svg>`;
};
