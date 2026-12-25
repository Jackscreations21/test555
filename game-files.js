/* Fetches the game's own files from its site (the same origin as this one on github.io), or the saved
   copies in data/ when they cannot be reached. Shared by index.html (front.js), theatres.html (app.js) and trapdoor.html. */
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
  // The game's own modules ({ hours: 'trapdoor/hours.js', … }): resolves to { hours: <module>, … }, or null.
  function modules(files) {
    if (local) return Promise.resolve(null);
    var names = Object.keys(files);
    return Promise.all(names.map(function (n) { return import(GAME + files[n]); })).then(function (all) {
      var out = {};
      names.forEach(function (n, i) { out[n] = all[i]; });
      return out;
    }).catch(function () { return null; });
  }
  root.GameFiles = { load: load, modules: modules };
})(this);
