/*
 * Decide Day or Night before the first paint, so Night never flashes Day.
 * Same key as the rest of apps.briidges.world, so a choice made anywhere there is kept here.
 * Loaded without defer, in <head>. The toggle itself lives in eg.js.
 */
(function () {
  'use strict';
  try {
    var saved = localStorage.getItem('briidges-theme');
    if (saved === 'night' || saved === 'day') document.documentElement.dataset.theme = saved;
  } catch (e) { /* storage blocked: follow the system */ }
})();
