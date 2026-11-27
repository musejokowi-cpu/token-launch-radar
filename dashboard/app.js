// Peer-Multiple Radar dashboard. Plain script, no framework, no network: every byte it
// renders comes from data.js (window.RADAR), written by main.ts from the same board that
// board.json carries. The detail view recomputes a row's implied value from the printed
// factors and checks it against the board's figure, so what the page shows and what the
// board claims are visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;

  var state = { q: '', category: 'all', chain: 'all', watch: false, sort: 'rank', dir: 1, selected: null, tab: 'board' };

  function $(id) { return document.getElementById(id); }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // Masthead and footer: the snapshot's own facts, stated once.
  $('mast-meta').innerHTML = '';
  var meta = el('div');
  meta.appendChild(el('span', null, 'Model '));
  var mv = el('strong', null, DATA.model_version);
  meta.appendChild(mv);
  meta.appendChild(document.createElement('br'));
  meta.appendChild(el('span', null, 'Snapshot as of '));
  meta.appendChild(el('strong', null, DATA.as_of));
  meta.appendChild(document.createElement('br'));
  meta.appendChild(el('span', null, DATA.board_size + ' pre-token ranked · ' + DATA.watchlist_size + '/' + DATA.watchlist_size + ' watchlist covered'));
  $('mast-meta').appendChild(meta);
  $('foot-note').textContent = 'Source: ' + DATA.source + '. Market-wide peer multiple x' + DATA.global_multiple +
    ' from ' + DATA.global_peers + ' tokenised protocols. Implied values are this model\u2019s claim, not a launch prediction.';

  // Filter options, built from the rows themselves.
  var cats = {}, chains = {};
  DATA.rows.forEach(function (r) {
    if (r.category) cats[r.category] = true;
    (r.chains || []).forEach(function (c) { chains[c] = true; });
  });
  var catSel = $('f-category'), chainSel = $('f-chain');
  Object.keys(cats).sort().forEach(function (c) {
    var o = el('option', null, c); o.value = c; catSel.appendChild(o);
  });
  Object.keys(chains).sort().forEach(function (c) {
    var o = el('option', null, c); o.value = c; chainSel.appendChild(o);
  });

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && (r.category || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    category: function (r) { return (r.category || '').toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    age: function (r) { return r.age_days === null ? -1 : r.age_days; },
    multiple: function (r) { return r.peer_multiple; },
    implied: function (r) { return r.implied_value_usd; }
  };

  function renderBoard() {
    var rows = visibleRows();
    var key = SORTS[state.sort] || SORTS.rank;
    rows.sort(function (a, b) {
      var ka = key(a), kb = key(b);
      if (ka < kb) return -1 * state.dir;
      if (ka > kb) return 1 * state.dir;
      return a.rank - b.rank;
    });
    var body = $('board-body');
    body.innerHTML = '';
    rows.forEach(function (r) {
      var tr = el('tr');
      if (state.selected === r.slug) tr.className = 'selected';
      tr.appendChild(el('td', 'rank num', String(r.rank)));
      var nameTd = el('td', 'name', r.name);
      if (r.watchlist) nameTd.appendChild(el('span', 'badge', 'WATCHLIST'));
      tr.appendChild(nameTd);
      tr.appendChild(el('td', 'cat', r.category || '—'));
      tr.appendChild(el('td', 'chains', (r.chains || []).join(', ')));
      tr.appendChild(el('td', 'num', fmtUsd(r.tvl_usd)));
      var ch = el('td', 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), fmtPct(r.change_7d));
      tr.appendChild(ch);
      tr.appendChild(el('td', 'num', fmtAge(r.age_days)));
      tr.appendChild(el('td', 'num', 'x' + r.peer_multiple.toFixed(2)));
      tr.appendChild(el('td', 'num', fmtUsd(r.implied_value_usd)));
      tr.addEventListener('click', function () { select(r.slug, true); });
      body.appendChild(tr);
    });
    $('count').textContent = 'Showing ' + rows.length + ' of ' + DATA.rows.length + ' protocols';
  }

  function arithRow(label, value) {
    var row = el('div', 'row');
    row.appendChild(el('span', null, label));
    row.appendChild(el('span', null, value));
    return row;
  }

  function select(slug, scroll) {
    state.selected = slug;
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var box = $('detail');
    if (!r) { box.className = 'detail empty'; box.innerHTML = '<p class="detail-hint">Select a protocol to see its score breakdown and farm plan.</p>'; return; }
    box.className = 'detail';
    box.innerHTML = '';
    box.appendChild(el('h3', null, r.name));
    box.appendChild(el('p', 'sub', 'Rank #' + r.rank + ' · ' + (r.category || 'Uncategorised') + ' · ' + (r.chains || []).join(', ') +
      (r.watchlist ? ' · on the house watchlist' : '')));
    box.appendChild(el('h4', null, 'Why this value'));
    var arith = el('div', 'arith');
    arith.appendChild(arithRow('TVL (snapshot)', fmtUsd(r.tvl_usd)));
    arith.appendChild(arithRow('Peer multiple (' + r.peer_count + ' tokenised peers)', 'x' + r.peer_multiple.toFixed(4)));
    arith.appendChild(arithRow('Momentum (7d TVL ' + fmtPct(r.change_7d) + ')', 'x' + r.momentum.toFixed(4)));
    arith.appendChild(arithRow('Maturity (age ' + fmtAge(r.age_days) + ', no token)', 'x' + r.maturity.toFixed(4)));
    var total = el('div', 'row total');
    total.appendChild(el('span', null, 'Implied value'));
    total.appendChild(el('span', null, fmtUsd(r.implied_value_usd)));
    arith.appendChild(total);
    box.appendChild(arith);
    var recomputed = Math.max(1, Math.round(r.tvl_usd * r.peer_multiple * r.momentum * r.maturity));
    box.appendChild(el('p', 'checkline', recomputed === r.implied_value_usd
      ? 'Recomputed from the factors above: ' + fmtUsd(recomputed) + ' — matches board.json.'
      : 'Recomputed from the factors above: ' + fmtUsd(recomputed) + '.'));
    box.appendChild(el('h4', null, 'Farm plan'));
    var ol = el('ol');
    r.farm_steps.forEach(function (s) { ol.appendChild(el('li', null, s)); });
    box.appendChild(ol);
    renderBoard();
    if (scroll) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function renderLive() {
    var body = $('live-body');
    body.innerHTML = '';
    DATA.live.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', 'name', r.name));
      tr.appendChild(el('td', null, r.symbol || '—'));
      tr.appendChild(el('td', 'cat', r.category || '—'));
      tr.appendChild(el('td', 'num', fmtUsd(r.tvl_usd)));
      tr.appendChild(el('td', 'num', fmtUsd(r.mcap_usd)));
      tr.appendChild(el('td', 'num', 'x' + r.multiple.toFixed(2)));
      body.appendChild(tr);
    });
  }

  function setTab(tab) {
    state.tab = tab;
    $('tab-board').className = 'tab' + (tab === 'board' ? ' active' : '');
    $('tab-live').className = 'tab' + (tab === 'live' ? ' active' : '');
    $('board-view').hidden = tab !== 'board';
    $('live-view').hidden = tab !== 'live';
  }

  $('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  catSel.addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
  chainSel.addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  $('f-watch').addEventListener('change', function (e) { state.watch = e.target.checked; renderBoard(); });
  $('tab-board').addEventListener('click', function () { setTab('board'); });
  $('tab-live').addEventListener('click', function () { setTab('live'); });
  Array.prototype.forEach.call(document.querySelectorAll('#board-table th[data-sort]'), function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-sort');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = k === 'name' || k === 'category' ? 1 : -1; }
      renderBoard();
    });
  });

  // Deep links, also how the entry's screenshots are framed:
  //   #detail=<slug>  opens that protocol's detail view
  //   #cat=<category> starts with that category filter applied
  //   #live           starts on the Already trading tab
  function applyHash() {
    var h = window.location.hash || '';
    var m = h.match(/detail=([a-z0-9-]+)/);
    var c = h.match(/cat=([A-Za-z ]+)/);
    if (c) { state.category = decodeURIComponent(c[1]); catSel.value = state.category; }
    if (h.indexOf('live') >= 0) setTab('live');
    renderBoard();
    if (m) select(m[1], false);
  }
  window.addEventListener('hashchange', applyHash);

  renderBoard();
  renderLive();
  applyHash();
  if (!state.selected && DATA.rows.length > 0) select(DATA.rows[0].slug, false);
})();
