// Simple shared outlines for the top bars, file browser and tabs.
Object.assign(icons, {
  sidebar: '<rect x="2" y="4" width="20" height="16" rx="3.3"/><path d="M9 4v16M5 8h1M5 11h1M5 14h1"/>',
  'arrow-left': '<path stroke-width="2.1" d="M15.5 4 7.5 12l8 8"/>',
  'chevron-right': '<path stroke-width="2.2" d="m9 5 7 7-7 7"/>',
  'arrow-down-wide-narrow': '<path d="M3 7h18M6 12h12M9 17h6"/>',
  'ellipsis-vertical':
    '<g fill="currentColor" stroke="none"><circle cx="4.7" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19.3" cy="12" r="1.9"/></g>',
  folder:
    '<path d="M2 6.6A2.6 2.6 0 0 1 4.6 4H9c2 0 2.3 2.6 4.3 2.6h6.1A2.6 2.6 0 0 1 22 9.2v8.2a2.6 2.6 0 0 1-2.6 2.6H4.6A2.6 2.6 0 0 1 2 17.4Z"/>',
  'file-text':
    '<path d="M15 2H6.7A2.2 2.2 0 0 0 4.5 4.2v15.6A2.2 2.2 0 0 0 6.7 22h10.6a2.2 2.2 0 0 0 2.2-2.2V7L15 2ZM14 2.5V7h5M8.5 12h7m-7 4h7"/>',
  search: '<circle cx="10.4" cy="10.4" r="7.6"/><path stroke-width="2.3" d="m16 16 5.6 5.6"/>',
  clock: '<circle cx="12" cy="12" r="9.8"/><path d="M12 5.7V12l4.1 2.6"/>',
  'book-open': '<path d="M12 6Q8 3 2 4.5v15Q8 18 12 21q4-3 10-1.5v-15Q16 3 12 6Zm0 0v15"/>',
  plus: '<path d="M12 3.5v17M3.5 12h17"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  collapse: '<path d="m6 3 6 6 6-6M6 21l6-6 6 6"/>',
  'code-xml': '<path d="m6.5 7-5 5 5 5m11-10 5 5-5 5M14 4l-4 16"/>',
  'git-branch':
    '<circle cx="6" cy="5" r="2.7"/><circle cx="18" cy="5" r="2.7"/><circle cx="6" cy="19" r="2.7"/><path d="M6 8v8M18 8c0 7-12 2.5-12 8"/>',
})
const colors = { purple: '#8268f4', blue: '#5199f6', orange: '#ffa440', green: '#35bfab' }
function folder(color, size = 38) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="${colors[color]}" aria-hidden="true">
    <path d="M1 11V9a4 4 0 0 1 4-4h7.3c3.1 0 3.6 3.8 7 3.8H31q3.1 0 3.8 2.2Z"/>
    <path d="M1 12.7h34v13.5a4.7 4.7 0 0 1-4.7 4.7H5.7A4.7 4.7 0 0 1 1 26.2Z"/>
  </svg>`
}
function icon(name, size = 22) {
  return `<svg class="i-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`
}
