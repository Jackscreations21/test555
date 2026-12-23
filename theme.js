/* The Theme button on index.html and trapdoor.html (the schedule page and the editor have their own,
   and all of them remember the same choice). */
(function () {
  'use strict';
  document.getElementById('theme-btn').addEventListener('click', function () {
    var root = document.documentElement;
    var dark = root.dataset.theme
      ? root.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('schedule-theme', root.dataset.theme); } catch (e) {}
  });
})();
