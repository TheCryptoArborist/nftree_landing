import {bindPilot} from './inventory-window.js';
// Fixed UTC times. Refreshes and subsequent builds cannot extend this window.
export const release=bindPilot(Date.parse('2026-12-21T18:12:00Z'),Date.parse('2026-12-21T18:42:00Z'));
