// Drawn for this app on a 24 by 24 grid.
const P = {
  today: '<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z"/><path d="M14.5 9.5v1M14.5 13.5v1"/>',
  spending: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M16 3.6A9 9 0 0 1 20.4 8H16z"/>',
  plan: '<path d="M4 5h4v14H4zM10 5h4v14h-4zM16 5h4v14h-4z"/>',
  timeline: '<path d="M3 6h9M7 12h10M12 18h9"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  back: '<path d="M14.5 5 8 12l6.5 7"/>', go: '<path d="M9 5l7 7-7 7"/>', add: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', del: '<path d="M9 6h11v12H9l-6-6zM12.5 10l4 4M16.5 10l-4 4"/>',
  alert: '<path d="M12 6v7M12 17.4v.1"/>', in: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>', debt: '<path d="M4 7h16v10H4zM15 7v10"/>', pot: '<path d="M6 9h12l1 9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 5h8v4H8z"/>', edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>',
  Food: '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0zM9 7.5c0-1.6 1.4-1.6 1.4-3.2M13.4 7.5c0-1.6 1.4-1.6 1.4-3.2"/>',
  Transport: '<path d="M5 5h14v12H5zM5 12h14M8 17v2.5M16 17v2.5M8.5 14.6v.1M15.5 14.6v.1"/>',
  'Rent and bills': '<path d="M4 11.5 12 4l8 7.5M6 10v10h12V10M10 20v-6h4v6"/>',
  'Phone and internet': '<path d="M7 3h10v18H7zM11 17.8h2"/>',
  'Girlfriend and dates': '<path d="M12 20s-8-4.8-8-10.4A4.2 4.2 0 0 1 12 7.600a4.200 4.200 0 0 1 8 2c0 5.600-8 10.400-8 10.400z"/>',
  Family: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="10" r="2.300"/><path d="M2.500 19c0-3.600 2.400-5.500 5.500-5.500s5.500 1.900 5.500 5.500M16.500 15c3 0 5 1.500 5 4"/>',
  Shopping: '<path d="M5 8h14l1 12H4zM8.500 11V7a3.500 3.500 0 0 1 7 0v4"/>',
  Health: '<path d="M9.500 4h5v5.500H20v5h-5.500V20h-5v-5.500H4v-5h5.500z"/>',
  Fun: '<path d="M7 7h10a5 5 0 0 1 4.600 7l-.900 2.600a2.300 2.300 0 0 1-4 .700L15 15H9l-1.700 2.300a2.300 2.300 0 0 1-4-.700L2.400 14A5 5 0 0 1 7 7zM7.500 9.800v3M6 11.300h3M16 11.300v.1"/>',
  Other: '<path d="M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z"/>',
};
export const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.Other}</svg>`;
