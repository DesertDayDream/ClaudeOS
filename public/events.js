// One shared live connection to the TerminalOS server for every part of the page
// (browsers only keep a handful of connections per site open at once).
export const events = new EventSource('/api/events?token=' + encodeURIComponent(window.CLAUDEOS_TOKEN || ''));
