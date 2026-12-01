// Lads Golf Weekend planner: data API for the website.
// Paste into Extensions > Apps Script in the "Lads Golf Weekend planner" sheet,
// then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).

var SHEET_ID = '1EtgRAkGv35rrFFtx6dwA8hpElGVH4L8PyK7p8zP_29Q';
function sheet_(name) { return SpreadsheetApp.openById(SHEET_ID).getSheetByName(name); }
function rows_(name) { return sheet_(name).getDataRange().getDisplayValues().slice(1); }
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function clean_(s, n) {
  var v = String(s == null ? '' : s).slice(0, n || 200);
  return /^[=+\-@]/.test(v) ? "'" + v : v; // never let input become a formula
}
function rowOf_(name, col, val) {
  var v = sheet_(name).getDataRange().getDisplayValues();
  for (var i = 1; i < v.length; i++) if (v[i][col] === val) return i + 1;
  return 0;
}

function state_() {
  var ev = {};
  rows_('Event').forEach(function (r) { if (r[0]) ev[r[0]] = r[1]; });
  ev.months = Number(ev.months) || 3;
  ev.locked = ev.locked || null;
  try { ev.draw = ev.draw ? JSON.parse(ev.draw) : null; } catch (e) { ev.draw = null; }

  var byId = {};
  var players = rows_('Players').filter(function (r) { return r[0]; }).map(function (r) {
    var p = { id: r[0], name: r[1], order: Number(r[2]) || 0, avail: {} };
    byId[p.id] = p; return p;
  });
  rows_('Availability').forEach(function (r) {
    var p = byId[r[0]];
    if (p && (r[2] === 'in' || r[2] === 'out')) p.avail[r[1]] = r[2];
  });
  players.sort(function (a, b) { return a.order - b.order; });

  var venues = rows_('Venues').filter(function (r) { return r[0]; }).map(function (r) {
    var votes = {};
    String(r[5] || '').split(',').filter(String).forEach(function (id) { votes[id] = true; });
    return { id: r[0], name: r[1], link: r[2], note: r[3], created: Number(r[4]) || 0, votes: votes };
  });
  return { event: ev, players: players, venues: venues };
}

function doGet() {
  var s = state_(); s.ok = true; return json_(s);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents);
    applyAll_(body.ops || [body]);
    SpreadsheetApp.flush();
    var s = state_(); s.ok = true; return json_(s);
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function setEvent_(key, value) {
  var s = sheet_('Event'), r = rowOf_('Event', 0, key);
  if (r) s.getRange(r, 2).setValue(value); else s.appendRow([key, value]);
}

// Apply a batch of changes in order. Runs of availability ticks are written in one go.
function applyAll_(ops) {
  var run = [];
  ops.forEach(function (op) {
    if (op && op.op === 'avail') { run.push(op); return; }
    if (run.length) { writeAvail_(run); run = []; }
    apply_(op);
  });
  if (run.length) writeAvail_(run);
}

function writeAvail_(ops) {
  var s = sheet_('Availability');
  var last = s.getLastRow();
  var rows = last > 1 ? s.getRange(2, 1, last - 1, 3).getDisplayValues().filter(function (r) { return r[0]; }) : [];
  var index = {};
  rows.forEach(function (r, i) { index[r[0] + '|' + r[1]] = i; });
  ops.forEach(function (b) {
    if (!/^[a-z0-9-]{1,40}$/.test(b.player) || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return;
    var st = b.status === 'in' || b.status === 'out' ? b.status : '';
    var k = b.player + '|' + b.date;
    if (k in index) rows[index[k]][2] = st;
    else if (st) { index[k] = rows.length; rows.push([b.player, b.date, st]); }
  });
  rows = rows.filter(function (r) { return r[2] === 'in' || r[2] === 'out'; });
  if (last > 1) s.getRange(2, 1, last - 1, 3).clearContent();
  if (rows.length) s.getRange(2, 1, rows.length, 3).setValues(rows);
}

function apply_(b) {
  var id = /^[a-z0-9-]{1,40}$/;
  switch (b.op) {
    case 'avail': {
      if (!id.test(b.player) || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) throw new Error('bad input');
      var st = b.status === 'in' || b.status === 'out' ? b.status : '';
      var s = sheet_('Availability'), v = s.getDataRange().getDisplayValues(), row = 0;
      for (var i = 1; i < v.length; i++) if (v[i][0] === b.player && v[i][1] === b.date) { row = i + 1; break; }
      if (row) { if (st) s.getRange(row, 3).setValue(st); else s.deleteRow(row); }
      else if (st) s.appendRow([b.player, b.date, st]);
      break;
    }
    case 'addPlayer':
      if (!id.test(b.id)) throw new Error('bad id');
      if (!rowOf_('Players', 0, b.id)) sheet_('Players').appendRow([b.id, clean_(b.name, 24), String(Date.now())]);
      break;
    case 'removePlayer': {
      var pr = rowOf_('Players', 0, b.id);
      if (pr) sheet_('Players').deleteRow(pr);
      var a = sheet_('Availability'), av = a.getDataRange().getDisplayValues();
      for (var j = av.length - 1; j >= 1; j--) if (av[j][0] === b.id) a.deleteRow(j + 1);
      break;
    }
    case 'addVenue':
      if (!id.test(b.id)) throw new Error('bad id');
      var link = String(b.link || '');
      if (link && !/^https:\/\//i.test(link)) link = '';
      sheet_('Venues').appendRow([b.id, clean_(b.name, 80), clean_(link, 300), clean_(b.note, 160), String(Date.now()),
        (b.votes || []).filter(function (x) { return id.test(x); }).join(',')]);
      break;
    case 'vote': {
      var vr = rowOf_('Venues', 0, b.id);
      if (!vr || !id.test(b.player)) break;
      var cell = sheet_('Venues').getRange(vr, 6);
      var list = String(cell.getDisplayValue() || '').split(',').filter(function (x) { return x && x !== b.player; });
      if (b.on) list.push(b.player);
      cell.setValue(list.join(','));
      break;
    }
    case 'removeVenue': {
      var rr = rowOf_('Venues', 0, b.id);
      if (rr) sheet_('Venues').deleteRow(rr);
      break;
    }
    case 'event': {
      var p = b.patch || {};
      ['title', 'tagline', 'startMonth', 'months', 'locked'].forEach(function (k) {
        if (k in p) setEvent_(k, clean_(p[k] == null ? '' : p[k], 120));
      });
      if ('draw' in p) setEvent_('draw', p.draw ? JSON.stringify(p.draw) : '');
      break;
    }
    case 'reset': {
      ['Availability', 'Venues'].forEach(function (n) {
        var s = sheet_(n), last = s.getLastRow();
        if (last > 1) s.deleteRows(2, last - 1);
      });
      setEvent_('locked', ''); setEvent_('draw', '');
      break;
    }
    default:
      throw new Error('unknown op');
  }
}
