/* The front page's Trapdoor card: "Opening soon", or the opening date, until the building is open. */
(function () {
  'use strict';
  GameFiles.load('trapdoor/venue.json', TrapdoorCore.readVenue).then(function (got) {
    var opens = TrapdoorCore.readOpens(got.data), d = new Date();
    if (TrapdoorCore.isOpen(opens, CalendarCore.ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()))) return;
    var tag = document.getElementById('trapdoor-soon');
    tag.textContent = TrapdoorCore.opensWords(opens, true);
    tag.hidden = false;
    document.getElementById('trapdoor-text').textContent = 'Five floors of things to do: escape rooms, bowling, an arcade and more. It is not open yet: look at the plans for it.';
    document.getElementById('trapdoor-go').textContent = 'See the plans';
  }).catch(function () { /* the card stays as it is */ });
})();
