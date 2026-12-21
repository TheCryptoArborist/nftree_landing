import {bindPilot} from './inventory-window.js';

// One fixed UTC interval. Redeployment cannot reset this window.
export const release=bindPilot(
  Date.parse('2026-12-21T15:57:00Z'),
  Date.parse('2026-12-21T16:57:00Z')
);
