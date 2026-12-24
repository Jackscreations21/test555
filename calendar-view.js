/* The month calendar on the page, shared by theatres.html (app.js), edit.html (edit.js) and trapdoor.html (trapdoor.js).
   Draws one month as a 7-column grid (weeks start Sunday), with each day's shows as small chips
   (on a phone: dots and a count). Full keyboard use: arrow keys move a day or a week, Home/End go to
   the start/end of the week, Page Up/Page Down change month, Enter (or Space) opens a day.
   Plain JavaScript, no dependencies; needs calendar-core.js. */
(function (root) {
  'use strict';

  var cal = root.CalendarCore;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* opts:
       grid, title, prev, next, todayBtn   elements
       today()            the theatre's today, "YYYY-MM-DD"
       shows(date)        [{ id, curtain, past, example, ghost: 'add'|'remove'|undefined,
                             show, times, color: another theatre's show, one entry for all its times that day }]
       dayClass(date)     extra classes for a day ('' if none)
       dayNote(date)      extra words for screen readers ('' if none)
       onOpen(date, e, showId)   a day (or one of its chips) was clicked or Enter was pressed
       onMonth()          the month shown changed (optional)
     Only for a calendar of something other than shows (trapdoor.html); left out, days read as shows:
       label(date, list)  the whole label for screen readers
       chip(x)            the element for one item of shows(date)
       dot(x)             its phone-width dot; with this given, no count is added after the dots */
  function make(opts) {
    var shown = cal.monthOf(opts.today());
    var cur = opts.today();       // the day that holds keyboard focus
    var open = null;              // the day whose detail is open

    function label(date, list) {
      if (opts.label) return opts.label(date, list);
      var words = cal.dayLabel(date, { long: true });
      var real = list.filter(function (x) { return x.ghost !== 'add'; });
      if (!real.length) words += ', no show';
      else {
        words += ', ' + real.length + (real.length === 1 ? ' show: ' : ' shows: ') + real.map(function (x) {
          return (x.show ? x.show + ' ' + x.times.map(cal.clock12).join(' and ') : cal.clock12(x.curtain) + ' ' + cal.kindOf(x.curtain)) + (x.past ? ' (over)' : '') + (x.ghost === 'remove' ? ' (to be removed)' : '');
        }).join(', ');
      }
      var adds = list.filter(function (x) { return x.ghost === 'add'; });
      if (adds.length) words += '; to be added: ' + adds.map(function (x) { return cal.clock12(x.curtain); }).join(', ');
      if (date === opts.today()) words += ', today';
      var extra = opts.dayNote ? opts.dayNote(date) : '';
      return words + (extra ? ', ' + extra : '');
    }

    function chip(x) {
      if (opts.chip) return opts.chip(x);
      var kind = cal.kindOf(x.curtain);
      var c = el('span', 'chip chip-' + (x.show ? 'other show-' + x.color : kind) + (x.past ? ' is-past' : '') + (x.ghost ? ' ghost-' + x.ghost : '') + (x.example ? ' is-example' : ''));
      c.dataset.show = x.id || '';
      c.appendChild(el('b', null, x.show || cal.clock12(x.curtain)));
      c.appendChild(el('span', 'chip-word', x.show ? x.times.map(cal.clock12).join(', ').replace(/ (am|pm), (.*\1)$/, ', $2') : x.ghost === 'add' ? 'New' : kind === 'matinee' ? 'Matinee' : 'Evening'));
      return c;
    }

    function render() {
      var g = cal.monthGrid(shown.y, shown.m);
      var today = opts.today();
      opts.title.textContent = g.title;
      if (cur < g.weeks[0][0].date || cur > g.weeks[g.weeks.length - 1][6].date) cur = g.first;
      var grid = opts.grid;
      grid.textContent = '';
      var head = el('div', 'cal-row cal-headrow');
      head.setAttribute('role', 'row');
      cal.DAY_SHORT.forEach(function (d, i) {
        var h = el('div', 'cal-colhead');
        h.setAttribute('role', 'columnheader');
        h.setAttribute('aria-label', cal.DAY_LONG[i]);
        h.appendChild(el('span', 'wide-only', d));
        h.appendChild(el('span', 'narrow-only', d.charAt(0)));
        head.appendChild(h);
      });
      grid.appendChild(head);
      g.weeks.forEach(function (w) {
        var row = el('div', 'cal-row');
        row.setAttribute('role', 'row');
        w.forEach(function (d) {
          var list = opts.shows(d.date);
          var real = list.filter(function (x) { return x.ghost !== 'add'; });
          var cls = ['cal-day'];
          if (!d.inMonth) cls.push('is-other');
          if (d.date === today) cls.push('is-today');
          if (d.date < today) cls.push('is-before');
          if (d.date === open) cls.push('is-open');
          if (real.length) cls.push('has-shows');
          if (real.length && real.every(function (x) { return x.past; })) cls.push('all-past');
          var extra = opts.dayClass ? opts.dayClass(d.date) : '';
          if (extra) cls.push(extra);
          var cell = el('div', cls.join(' '));
          cell.setAttribute('role', 'gridcell');
          cell.dataset.date = d.date;
          cell.tabIndex = d.date === cur ? 0 : -1;
          cell.setAttribute('aria-label', label(d.date, list));
          cell.setAttribute('aria-selected', d.date === open ? 'true' : 'false');
          var num = el('span', 'cal-num', String(d.day));
          num.setAttribute('aria-hidden', 'true');
          cell.appendChild(num);
          if (d.date === today) { var tl = el('span', 'cal-todaytag', 'Today'); tl.setAttribute('aria-hidden', 'true'); cell.appendChild(tl); }
          if (list.length) {
            var chips = el('div', 'cal-chips');
            chips.setAttribute('aria-hidden', 'true');
            list.forEach(function (x) { chips.appendChild(chip(x)); });
            cell.appendChild(chips);
            var dots = el('div', 'cal-dots');
            dots.setAttribute('aria-hidden', 'true');
            list.forEach(function (x) {
              if (opts.dot) { dots.appendChild(opts.dot(x)); return; }
              dots.appendChild(el('span', 'dot dot-' + (x.show ? 'other show-' + x.color : cal.kindOf(x.curtain)) + (x.ghost ? ' ghost-' + x.ghost : '') + (x.past ? ' is-past' : '')));
            });
            if (real.length > 1 && !opts.dot) dots.appendChild(el('span', 'dot-count', String(real.length)));
            cell.appendChild(dots);
          }
          row.appendChild(cell);
        });
        grid.appendChild(row);
      });
    }

    function cellFor(date) { return opts.grid.querySelector('[data-date="' + date + '"]'); }

    function focusDate(date) {
      var m = cal.monthOf(date);
      var changed = m.y !== shown.y || m.m !== shown.m;
      cur = date;
      if (changed) { shown = m; render(); if (opts.onMonth) opts.onMonth(); }
      Array.prototype.forEach.call(opts.grid.querySelectorAll('[role="gridcell"]'), function (c) { c.tabIndex = c.dataset.date === date ? 0 : -1; });
      var c = cellFor(date);
      if (c) c.focus();
    }

    function showMonth(y, m) {
      shown = { y: y, m: m };
      var g = cal.monthGrid(y, m);
      if (cur < g.first || cur > g.last) cur = (opts.today() >= g.first && opts.today() <= g.last) ? opts.today() : g.first;
      render();
      if (opts.onMonth) opts.onMonth();
    }

    opts.prev.addEventListener('click', function () { var n = cal.addMonths(shown.y, shown.m, -1); showMonth(n.y, n.m); });
    opts.next.addEventListener('click', function () { var n = cal.addMonths(shown.y, shown.m, 1); showMonth(n.y, n.m); });
    opts.todayBtn.addEventListener('click', function () {
      var t = opts.today();
      var m = cal.monthOf(t);
      cur = t;
      showMonth(m.y, m.m);
      opts.onOpen(t, { fromToday: true });
      var c = cellFor(t); if (c) c.focus();
    });

    opts.grid.addEventListener('click', function (e) {
      var c = e.target.closest('[role="gridcell"]');
      if (!c) return;
      var ch = e.target.closest('.chip');
      cur = c.dataset.date;
      Array.prototype.forEach.call(opts.grid.querySelectorAll('[role="gridcell"]'), function (x) { x.tabIndex = x === c ? 0 : -1; });
      opts.onOpen(c.dataset.date, e, ch ? ch.dataset.show : null);
    });
    opts.grid.addEventListener('keydown', function (e) {
      var c = e.target.closest('[role="gridcell"]');
      if (!c || e.altKey || e.metaKey) return;
      var d = c.dataset.date, w = cal.weekday(d), to = null;
      switch (e.key) {
        case 'ArrowLeft': to = cal.ymd(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8) - 1); break;
        case 'ArrowRight': to = cal.ymd(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8) + 1); break;
        case 'ArrowUp': to = cal.ymd(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8) - 7); break;
        case 'ArrowDown': to = cal.ymd(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8) + 7); break;
        case 'Home': to = cal.ymd(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8) - w); break;
        case 'End': to = cal.ymd(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8) + 6 - w); break;
        case 'PageUp': case 'PageDown':
          var n = cal.addMonths(+d.slice(0, 4), +d.slice(5, 7), e.key === 'PageUp' ? -1 : 1);
          var last = +cal.ymd(n.y, n.m + 1, 0).slice(8);
          to = cal.ymd(n.y, n.m, Math.min(+d.slice(8), last));
          break;
        case 'Enter': case ' ':
          e.preventDefault();
          opts.onOpen(d, e, null);
          return;
        default: return;
      }
      e.preventDefault();
      if (e.shiftKey && opts.onShiftMove) opts.onShiftMove(d, to);
      focusDate(to);
    });

    return {
      render: render,
      setOpen: function (date) { open = date; },
      getOpen: function () { return open; },
      goTo: function (date) { cur = date; shown = cal.monthOf(date); render(); if (opts.onMonth) opts.onMonth(); },
      focusDate: focusDate,
      shown: function () { return { y: shown.y, m: shown.m }; },
      focused: function () { return cur; },
      hasFocus: function () { return opts.grid.contains(document.activeElement); }
    };
  }

  root.CalendarView = { make: make };
})(this);
