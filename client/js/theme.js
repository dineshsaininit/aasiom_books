'use strict';
/* Runs before the first paint so a dark-theme user never sees a light flash. */
try {
  const p = JSON.parse(localStorage.getItem('aasiom_prefs') || '{}'), r = document.documentElement;
  if (p.theme) r.dataset.theme = p.theme;
  if (p.accent) r.dataset.accent = p.accent;
} catch (e) { /* storage blocked: keep the defaults */ }
