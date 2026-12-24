/* Fetches the game's own files from its site (the same origin as this one on github.io), or the saved
   copies in data/ when they cannot be reached. Shared by index.html (front.js) and trapdoor.html. */
(function (root) {
  'use strict';
  var GAME = '/midtown_theater_gms/assets/';
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  function getJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' answered ' + r.status);
      return r.json();
    });
  }
  // file: 'trapdoor/hours.json'. Resolves to { data, saved }: saved is true for the copy in data/.
  function load(file, usable) {
    var name = file.split('/').pop();
    function check(d) { if (!usable(d)) throw new Error(name + ' is not what was expected'); return d; }
    var live = local ? Promise.reject() : getJson(GAME + file).then(function (d) { return { data: check(d), saved: false }; });
    return live.catch(function () { return getJson('data/' + name).then(function (d) { return { data: check(d), saved: true }; }); });
  }
  root.GameFiles = { load: load };
})(this);
