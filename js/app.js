/*
 * app.js - the page. Reads the paste box, asks CinParser for results, shows them.
 *
 * SAFETY: pasted text reaches the page only through el(), which uses
 * textContent, so the browser treats it as plain text and never as HTML.
 * Do not use innerHTML, insertAdjacentHTML or document.write in this file.
 */
(function () {
  'use strict';

  const ROWS_AT_A_TIME = 200;
  const TYPING_DELAY = 150;
  const STACKED = window.matchMedia('(max-width: 1119px)'); // Same width as in styles.css.
  const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');

  const EXAMPLE = 'U51900KA2010PTC053234';

  const SAMPLE_MIX = [
    'L92142MH2002PLC135964',
    'U51900KA2010PTC053234',
    'AAB-9032',
    'U74899DL1995GOI068150',
    'U40109MH2005SGC153645',
    'ACY-2423',
    'U72900MH2007PLC234712',
    'U74899DL1995PLC06668',
    'U51900KA2O10PTC053234',
    'AAJ-858',
    'AAB9032'
  ].join('\n');

  const EDGE_CASES = [
    'Company name\tCIN\tPAN',
    'Tata Teleservices Limited\tU74899DL1995PLC066685\tABCDE1234F',
    'CIN: u72900mh2007plc234712',
    'U 51900 KA 2010 PTC 053234',
    'AAA1234',
    'U47594DC2026PTC472736',
    'U74900KA2011FLC058752',
    'U51900KA1855PTC053234',
    'L51900KA2010PTC053234',
    'X51900XX1849PVT000000',
    '51900KA2010PTC053234',
    'AAB-9O32',
    'U74899DL1995PLC066685, AAB-903',
    'ABCDE1234F',
    '22ABCDE1234F1Z5',
    '00012345',
    'Name only, no number'
  ].join('\n');

  const FILTERS = {
    all: () => true,
    valid: row => row.valid,
    invalid: row => !row.valid,
    company: row => row.kind === 'CIN',
    llp: row => row.kind === 'LLPIN'
  };

  const $ = id => document.getElementById(id);
  const input = $('input');
  const table = $('table');

  const state = { rows: [], shown: [], drawn: 0, filter: 'all', query: '', headersSkipped: 0 };
  let typingTimer = 0;
  let lastLength = 0;

  // ---------- Building elements ----------

  // The only place pasted text enters the page. Text children become text
  // nodes, so "<script>" is shown as those eight characters.
  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const child of children) if (child != null) node.append(child instanceof Node ? child : String(child));
    return node;
  }

  function cell(className, ...children) {
    const node = el('td', className, ...children);
    node.setAttribute('role', 'cell');
    return node;
  }

  const shorten = (text, max) => text.length > max ? text.slice(0, max) + '…' : text;
  const oneLine = text => text.trim().replace(/\s*\t\s*/g, ' | ');

  // ---------- Breakdown of one number ----------

  function meaning(part, row) {
    const d = row.details;
    switch (part.field) {
      case 'listing': return d.listing === 'Listed' ? 'Listed on a stock exchange' : 'Not listed on a stock exchange';
      case 'industry': return 'Main business activity (NIC code)';
      case 'state': return d.state + ', ROC ' + d.roc.text;
      case 'year': return 'Year of incorporation';
      case 'type': return d.type;
      case 'registration': return 'Serial number given by the ROC';
      case 'letters': return 'Series letters, issued in alphabetical order';
      default: return 'Serial number within the series';
    }
  }

  // Which characters to mark red. A part that is too short has nothing wrong
  // with the characters it does have; its gap is drawn as empty tiles instead.
  function wrongPositions(row) {
    const wrong = new Set();
    for (const part of row.parts) {
      const errors = row.errors.filter(e => e.field === part.field);
      const tooShort = part.text.length < part.length;
      for (const e of tooShort ? errors.slice(1) : errors) {
        for (let i = e.start; i <= e.end; i++) wrong.add(i);
      }
    }
    return wrong;
  }

  function tiles(row) {
    const strip = el('div', 'tiles');
    strip.setAttribute('aria-hidden', 'true'); // The list below says the same in words.
    const wrong = wrongPositions(row);
    const add = (text, className, position) => strip.append(el('div', 'tile ' + className, el('b', '', text), el('small', '', position)));
    let next = 1;
    for (const part of row.parts) {
      if (part.start > next) add(row.value[next - 1], 'starts ends', ''); // The hyphen in an LLPIN.
      const gap = Math.max(0, part.length - part.text.length);
      const size = part.text.length + gap;
      for (let i = 0; i < size; i++) {
        const position = part.start + i;
        const missing = i >= part.text.length;
        const bad = !missing && wrong.has(position);
        add(missing ? '?' : part.text[i],
          'p-' + part.field + (i === 0 ? ' starts' : '') + (i === size - 1 ? ' ends' : '') + (missing ? ' missing' : '') + (bad ? ' wrong' : ''),
          bad ? position : '');
      }
      next = part.end + 1;
    }
    strip.style.setProperty('--n', strip.childElementCount);
    return strip;
  }

  function partsList(row) {
    const list = el('dl', 'parts');
    for (const part of row.parts) {
      const errors = row.errors.filter(e => e.field === part.field);
      const about = el('dd');
      if (errors.length) errors.forEach(e => about.append(el('span', '', e.message)));
      else about.append(meaning(part, row));
      list.append(el('div', errors.length ? 'bad' : '',
        el('span', part.text ? 'chars p-' + part.field : 'chars is-missing', part.text || 'Missing'),
        el('dt', '', part.label),
        about));
    }
    return list;
  }

  function breakdown(row) {
    const box = el('div', 'breakdown');
    row.errors.filter(e => e.start === null).forEach(e => box.append(el('p', 'whole', e.message)));
    if (row.parts.length) box.append(tiles(row), partsList(row));
    if (row.suggestion) box.append(el('p', 'extra', 'Possible correction: ', el('code', '', row.suggestion), '. Check it against the original document.'));
    row.notes.forEach(note => box.append(el('p', 'extra extra-note', note)));
    if (row.kind === 'LLPIN') box.append(el('p', 'extra extra-plain', 'An LLPIN doesn\'t show the state, year or ROC. Look those up on MCA.'));
    if (oneLine(row.input) !== row.value) box.append(el('p', 'extra extra-plain', 'Pasted on line ' + row.line + ': ' + shorten(oneLine(row.input), 300)));
    return box;
  }

  // ---------- Results table ----------

  function rocShort(roc) {
    if (roc.certain) return 'ROC ' + roc.text;
    return roc.text.includes('district') ? 'ROC depends on district' : 'ROC: confirm on MCA';
  }

  function drawRow(row, index) {
    const d = row.details;
    const isNumber = row.parts.length > 0 || row.kind !== 'UNKNOWN';
    const number = el('span', isNumber ? 'number' : 'number is-text', shorten(oneLine(row.value), 90));

    const tags = el('div', 'tags');
    if (row.duplicateOf !== null) tags.append(el('span', 'tag', row.duplicateOf === row.line ? 'Repeated on this line' : 'Same as line ' + row.duplicateOf));
    const notes = row.notes.length - (row.duplicateOf !== null ? 1 : 0);
    if (notes) tags.append(el('span', 'tag tag-note', notes + (notes === 1 ? ' note' : ' notes')));

    const toggle = el('button', 'toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Show breakdown of ' + shorten(oneLine(row.value), 40));

    const tr = el('tr', 'row',
      cell('c-line', el('span', 'word', 'Line '), row.line),
      cell('c-number', number, tags),
      cell('c-format', el('span', row.valid ? 'chip chip-valid' : 'chip chip-invalid', row.valid ? 'Valid' : 'Invalid')));

    if (!row.valid) {
      // Name the specific problem first; "20 characters, needs 21" is less use.
      const first = row.errors.find(e => e.start !== null) || row.errors[0];
      const others = row.errors.length - 1;
      const problem = cell('c-problem', first.message, others ? el('span', 'sub', 'and ' + others + ' more') : null);
      problem.colSpan = 4;
      tr.append(problem);
    } else if (row.kind === 'LLPIN') {
      const none = cell('c-llp', el('span', 'sub', 'State, year and ROC aren\'t part of an LLPIN'));
      none.colSpan = 3;
      tr.append(cell('c-type', 'LLP'), none);
    } else {
      tr.append(
        cell('c-type', d.type),
        cell('c-listing', d.listing),
        cell('c-state', el('span', 'name', d.state), el('span', 'sub', rocShort(d.roc))),
        cell('c-year', d.year));
    }
    tr.append(cell('c-open', toggle));
    tr.setAttribute('role', 'row');

    const body = el('tbody', 'item', tr);
    body.setAttribute('role', 'rowgroup');
    body.dataset.index = index;
    return body;
  }

  // The breakdown is built the first time a row is opened, which keeps long
  // lists quick.
  function toggleItem(body) {
    const open = body.classList.toggle('open');
    const toggle = body.querySelector('.toggle');
    let detail = body.querySelector('.detail');
    if (!detail) {
      const box = cell('', breakdown(state.shown[body.dataset.index]));
      box.colSpan = 8;
      detail = el('tr', 'detail', box);
      detail.setAttribute('role', 'row');
      detail.id = 'detail-' + body.dataset.index;
      toggle.setAttribute('aria-controls', detail.id);
      body.append(detail);
    }
    detail.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  function drawMore() {
    const end = Math.min(state.shown.length, state.drawn + ROWS_AT_A_TIME);
    const batch = document.createDocumentFragment();
    for (; state.drawn < end; state.drawn++) batch.append(drawRow(state.shown[state.drawn], state.drawn));
    table.append(batch);
    const left = state.shown.length - state.drawn;
    $('more').hidden = !left;
    $('more').textContent = 'Show ' + Math.min(left, ROWS_AT_A_TIME) + ' more';
  }

  // ---------- Filter and search ----------

  function searchText(row) {
    const d = row.details || {};
    return [row.value, row.value.replace('-', ''), row.input, d.state, d.roc && d.roc.text, d.type, d.entity, d.listing, d.year]
      .filter(Boolean).join('\n').toLowerCase();
  }

  function refresh() {
    const query = state.query.trim().toLowerCase();
    state.shown = state.rows.filter(row => FILTERS[state.filter](row) && (!query || searchText(row).includes(query)));
    state.drawn = 0;
    table.querySelectorAll('tbody').forEach(body => body.remove());
    drawMore();

    const none = !state.shown.length;
    table.hidden = none;
    $('no-match').hidden = !none;
    $('copy').disabled = $('download').disabled = none;
    for (const pill of $('pills').children) pill.setAttribute('aria-pressed', String(pill.dataset.filter === state.filter));

    const total = state.rows.length;
    let text = (state.shown.length === total ? '' : 'Showing ' + state.shown.length + ' of ') + total + (total === 1 ? ' result' : ' results');
    if (state.headersSkipped) text += '. ' + (state.headersSkipped === 1 ? 'Heading row' : state.headersSkipped + ' heading rows') + ' skipped';
    $('showing').textContent = text + '.' + (none ? '' : ' Select a result to see what each part means.');
  }

  function resetFilters() {
    state.filter = 'all';
    state.query = $('search').value = '';
  }

  // ---------- Checking what was pasted ----------

  function check() {
    clearTimeout(typingTimer);
    lastLength = input.value.length;
    const result = CinParser.parseBulk(input.value);
    state.rows = result.rows;
    state.headersSkipped = result.summary.headersSkipped;

    const any = result.rows.length > 0;
    $('filled').hidden = !any;
    $('empty').hidden = any;
    $('clear').hidden = !input.value;
    $('layout').classList.toggle('has-results', any);
    $('empty-title').textContent = input.value.trim() ? 'No numbers to check yet' : 'Results appear here as you paste';
    if (!any) return;

    for (const node of $('summary').querySelectorAll('[data-count]')) {
      node.textContent = result.summary[node.dataset.count].toLocaleString('en-IN');
    }
    document.querySelector('.is-invalid').classList.toggle('has-some', result.summary.invalid > 0);
    refresh();
  }

  // After a whole list arrives: start fresh, and on a phone fold the paste box
  // away so the results are on screen.
  function checkNewList() {
    resetFilters();
    check();
    if (!state.rows.length) return;
    if (state.rows.length === 1) toggleItem(table.querySelector('.item'));
    if (STACKED.matches) {
      input.blur();
      $('paste').scrollIntoView({ behavior: CALM.matches ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function load(text) {
    input.value = text;
    input.scrollTop = 0;
    checkNewList();
  }

  // ---------- Copy and CSV ----------

  const COLUMNS = ['Line', 'Number', 'Format', 'Entity', 'Company type', 'Listing', 'State', 'ROC', 'Year', 'Problems', 'Notes', 'Pasted text'];

  function exportRow(row) {
    const d = row.details || {};
    const llp = row.kind === 'LLPIN';
    return [
      row.line, row.value, row.valid ? 'Valid' : 'Invalid', d.entity, d.type,
      llp ? 'Not applicable' : d.listing,
      llp ? 'Not in LLPIN' : d.state,
      llp ? 'Not in LLPIN' : d.roc && d.roc.text,
      llp ? 'Not in LLPIN' : d.year,
      row.errors.map(e => e.message).join(' '), row.notes.join(' '), oneLine(row.input)
    ].map(safeCell);
  }

  // Excel and Google Sheets run a cell as a formula when it starts with one of
  // these characters. A leading apostrophe makes it plain text.
  function safeCell(value) {
    const text = String(value == null ? '' : value).replace(/[\u0000-\u001F\u007F]+/g, ' ');
    return /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/.test(text) ? "'" + text : text;
  }

  const quoted = text => '"' + text.replace(/"/g, '""') + '"';

  function toCsv(rows) {
    // The first character tells Excel the file is UTF-8.
    return '\uFEFF' + [COLUMNS, ...rows.map(exportRow)].map(cells => cells.map(quoted).join(',')).join('\r\n') + '\r\n';
  }

  // Tab-separated, which pastes straight into spreadsheet cells.
  function toClipboardText(rows) {
    return [COLUMNS, ...rows.map(exportRow)].map(cells => cells.map(c => c.includes('"') ? quoted(c) : c).join('\t')).join('\n');
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // Older browsers, or a page not on https.
      const box = el('textarea', 'sr-only');
      box.value = text;
      document.body.append(box);
      box.select();
      const done = document.execCommand('copy');
      box.remove();
      return done;
    }
  }

  function confirmOn(button, message) {
    const label = button.dataset.label || (button.dataset.label = button.textContent);
    button.textContent = message;
    clearTimeout(button.timer);
    button.timer = setTimeout(() => { button.textContent = label; }, 2000);
  }

  function download() {
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([toCsv(state.shown)], { type: 'text/csv;charset=utf-8' }));
    link.download = 'cin-llpin-check-' + date + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // ---------- Events ----------

  input.addEventListener('input', event => {
    const cameInOneGo = /^insertFrom(Paste|Drop)/.test(event.inputType || '') || input.value.length - lastLength >= 8;
    lastLength = input.value.length;
    clearTimeout(typingTimer);
    if (cameInOneGo) checkNewList();
    else typingTimer = setTimeout(check, TYPING_DELAY);
  });

  $('load-sample').addEventListener('click', () => load(SAMPLE_MIX));
  $('load-edge').addEventListener('click', () => load(EDGE_CASES));
  $('clear').addEventListener('click', () => { input.value = ''; resetFilters(); check(); input.focus(); });

  table.addEventListener('click', event => {
    const row = event.target.closest('.row');
    if (!row || String(window.getSelection())) return; // Selecting text to copy is not a click.
    toggleItem(row.parentElement);
  });

  $('pills').addEventListener('click', event => {
    const pill = event.target.closest('[data-filter]');
    if (!pill) return;
    state.filter = pill.dataset.filter;
    refresh();
  });
  $('search').addEventListener('input', event => { state.query = event.target.value; refresh(); });
  $('reset').addEventListener('click', () => { resetFilters(); refresh(); });
  $('more').addEventListener('click', drawMore);

  $('copy').addEventListener('click', async event => {
    const button = event.currentTarget;
    const count = state.shown.length;
    const done = await copyText(toClipboardText(state.shown));
    confirmOn(button, done ? 'Copied ' + count + (count === 1 ? ' row' : ' rows') : 'Copy failed');
  });
  $('download').addEventListener('click', download);

  $('empty-example').append(breakdown(CinParser.parseBulk(EXAMPLE).rows[0]));
  check(); // Browsers may keep the pasted text when the page is reloaded.
})();
