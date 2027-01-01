/*
 * parser.js - turns pasted text into checked CIN and LLPIN results.
 *
 * Text in, plain objects out. Nothing here touches the page or the network.
 * Load js/codes.js first.
 *
 *   CinParser.parseBulk(text)  ->  { rows: [row, ...], summary: {...} }
 *
 * Each row:
 *   line         line number in the pasted text, from 1
 *   input        the line as pasted
 *   kind         'CIN' | 'LLPIN' | 'PAN' | 'GSTIN' | 'DIN' | 'UNKNOWN'
 *   value        the cleaned-up number
 *   valid        true when the FORMAT is valid. It does not mean the company
 *                exists or is active: there is no check digit to test.
 *   errors       every problem found: { field, message, start, end }
 *                start and end are character positions in value, from 1. When
 *                something is missing, end is start - 1. Both are null when the
 *                message is about the whole number.
 *   notes        things worth knowing that do not make it invalid
 *   suggestion   a likely correction, or null. Never applied automatically.
 *   duplicateOf  line number of the first copy, or null
 *   details      decoded parts. A part that could not be read is null.
 *   parts        value split into its parts, for display:
 *                { field, label, length, text, start, end }. length is how long
 *                the part should be. Found even when the number is broken.
 *                Empty for anything that is not a CIN or LLPIN.
 *
 * summary counts rows. companies and llps count every CIN and LLPIN row, valid
 * or not.
 */
(function (root) {
  'use strict';

  var codes = root.CinCodes || (typeof require === 'function' ? require('./codes.js') : null);
  if (!codes) throw new Error('Load js/codes.js before js/parser.js');

  var CIN_LENGTH = 21;
  var YEAR_MIN = 1850;
  // Moves forward by itself each January, but never drops below 2027 if a
  // computer's clock is wrong.
  var YEAR_MAX = Math.max(2027, new Date().getFullYear());
  var LIMITED_LIABILITY_YEAR = 1857;

  // The six parts of a CIN, in order.
  var PARTS = [
    { field: 'listing', label: 'Listing letter', length: 1, type: 'letter' },
    { field: 'industry', label: 'Industry code', length: 5, type: 'digit' },
    { field: 'state', label: 'State code', length: 2, type: 'letter' },
    { field: 'year', label: 'Year', length: 4, type: 'digit' },
    { field: 'type', label: 'Company type', length: 3, type: 'letter' },
    { field: 'registration', label: 'Registration number', length: 6, type: 'digit' }
  ];

  // Characters that get mistyped or misread for each other.
  var LETTER_TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' };
  var DIGIT_TO_LETTERS = { 0: ['O'], 1: ['L', 'I'], 2: ['Z'], 5: ['S'], 6: ['G'], 8: ['B'] };

  var LOOKALIKES = [
    { kind: 'GSTIN', pattern: /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/, message: 'This looks like a GSTIN, not a CIN or LLPIN.' },
    { kind: 'PAN', pattern: /^[A-Z]{5}\d{4}[A-Z]$/, message: 'This looks like a PAN, not a CIN or LLPIN.' },
    { kind: 'DIN', pattern: /^\d{8}$/, message: 'This looks like a DIN (a director\'s number), not a CIN or LLPIN.' }
  ];

  // ---------- Small helpers ----------

  function isDigit(ch) { return ch >= '0' && ch <= '9'; }
  function isLetter(ch) { return ch >= 'A' && ch <= 'Z'; }
  function fits(ch, type) { return type === 'digit' ? isDigit(ch) : isLetter(ch); }
  function has(table, key) { return Object.prototype.hasOwnProperty.call(table, key); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function error(field, message, start, end) { return { field: field, message: message, start: start, end: end }; }

  // Uppercases and removes what copy-paste leaves behind: invisible characters,
  // full-width letters, non-breaking spaces and long dashes.
  function clean(text) {
    return text
      .normalize('NFKC')
      .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .toUpperCase();
  }

  // ---------- Checking one CIN ----------

  /*
   * Splits a CIN into its six parts. When the length is wrong, fixed positions
   * would blame every character after the gap, so this finds the split that
   * needs the fewest corrections and the error lands on the part that is off.
   */
  function splitCin(value) {
    var memo = {};

    function partCost(part, text) {
      var cost = Math.abs(text.length - part.length) * 3;
      for (var i = 0; i < text.length; i++) {
        if (fits(text[i], part.type)) continue;
        var swap = part.type === 'digit' ? has(LETTER_TO_DIGIT, text[i]) : has(DIGIT_TO_LETTERS, text[i]);
        cost += swap ? 1 : 2;
      }
      if (!text) return cost;
      if (part.field === 'listing' && text !== 'L' && text !== 'U') cost += 1;
      if (part.field === 'state' && !has(codes.STATES, text)) cost += 1;
      if (part.field === 'type' && !has(codes.TYPES, text)) cost += 1;
      if (part.field === 'year' && !/^(18|19|20)/.test(text)) cost += 1;
      return cost;
    }

    function best(partIndex, from) {
      var key = partIndex + ':' + from;
      if (memo[key]) return memo[key];
      var part = PARTS[partIndex];
      var left = value.length - from;
      var result;
      if (partIndex === PARTS.length - 1) {
        result = { cost: partCost(part, value.slice(from)), lengths: [left] };
      } else {
        // Try the correct length first so that ties keep the normal layout.
        var lengths = [part.length];
        for (var n = 0; n <= part.length + 4; n++) if (n !== part.length) lengths.push(n);
        lengths.forEach(function (length) {
          if (length > left) return;
          var rest = best(partIndex + 1, from + length);
          var cost = partCost(part, value.slice(from, from + length)) + rest.cost;
          if (!result || cost < result.cost) result = { cost: cost, lengths: [length].concat(rest.lengths) };
        });
      }
      memo[key] = result;
      return result;
    }

    var split = best(0, 0);
    var position = 0;
    return {
      cost: split.cost,
      parts: split.lengths.map(function (length, i) {
        var text = value.slice(position, position + length);
        var out = { spec: PARTS[i], text: text, start: position + 1, end: position + length };
        position += length;
        return out;
      })
    };
  }

  // Wrong length or wrong kind of character. Returns one error per problem.
  function shapeErrors(part) {
    var spec = part.spec;
    var errors = [];
    if (!part.text) {
      var hint = spec.field === 'listing' ? ' A CIN starts with L (listed) or U (unlisted).' : '';
      return [error(spec.field, spec.label + ' is missing.' + hint, part.start, part.end)];
    }
    if (part.text.length !== spec.length) {
      var unit = part.text.split('').every(function (c) { return fits(c, spec.type); }) ? spec.type : 'character';
      errors.push(error(spec.field,
        spec.label + ' "' + part.text + '" has ' + plural(part.text.length, unit) + ', needs ' + spec.length + '.',
        part.start, part.end));
    }
    for (var i = 0; i < part.text.length; i++) {
      var ch = part.text[i];
      if (fits(ch, spec.type)) continue;
      var at = part.start + i;
      var options = spec.type === 'digit'
        ? (has(LETTER_TO_DIGIT, ch) ? [LETTER_TO_DIGIT[ch]] : [])
        : (DIGIT_TO_LETTERS[ch] || []);
      if (spec.field === 'listing') options = options.filter(function (o) { return o === 'L'; });
      errors.push(error(spec.field,
        'Character ' + at + ' is the ' + (isDigit(ch) ? 'digit ' : 'letter ') + ch + ', but the ' +
        spec.label.toLowerCase() + ' takes only ' + spec.type + 's.' +
        (options.length ? ' Did you mean the ' + (spec.type === 'digit' ? 'digit ' : 'letter ') + options.join(' or ') + '?' : ''),
        at, at));
    }
    return errors;
  }

  // Right shape, but is the value itself acceptable?
  function valueErrors(part, yearMax) {
    var field = part.spec.field;
    var text = part.text;
    var at = function (message) { return [error(field, message, part.start, part.end)]; };
    var hint;

    if (field === 'listing' && text !== 'L' && text !== 'U') {
      return at('"' + text + '" is not a listing letter. It must be L (listed) or U (unlisted).');
    }
    if (field === 'state' && !has(codes.STATES, text)) {
      hint = has(codes.STATE_HINTS, text) ? ' ' + codes.STATE_HINTS[text] : '';
      return at('"' + text + '" is not a known state or ROC code.' + hint);
    }
    if (field === 'year') {
      if (Number(text) < YEAR_MIN) return at('Year ' + text + ' is too early. The earliest accepted is ' + YEAR_MIN + '.');
      if (Number(text) > yearMax) return at('Year ' + text + ' is in the future.');
    }
    if (field === 'type' && !has(codes.TYPES, text)) {
      hint = has(codes.TYPE_HINTS, text) ? ' ' + codes.TYPE_HINTS[text] : '';
      return at('"' + text + '" is not a known company type code.' + hint);
    }
    if (field === 'registration' && /^0+$/.test(text)) {
      return at('Registration number cannot be all zeros.');
    }
    return [];
  }

  // If swapping lookalike characters makes the whole CIN valid, offer that.
  function suggestCin(parts, yearMax) {
    var fixed = '';
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (part.text.length !== part.spec.length) return null;
      var options = [''];
      part.text.split('').forEach(function (ch) {
        var choices = fits(ch, part.spec.type) ? [ch]
          : part.spec.type === 'digit' ? [LETTER_TO_DIGIT[ch]] : DIGIT_TO_LETTERS[ch];
        if (!choices || !choices[0]) { options = []; return; }
        var next = [];
        options.forEach(function (o) { choices.forEach(function (c) { next.push(o + c); }); });
        options = next;
      });
      var good = options.filter(function (o) { return !valueErrors({ spec: part.spec, text: o }, yearMax).length; });
      if (!good.length) return null;
      fixed += good[0];
    }
    return fixed;
  }

  function describePart(part) {
    return {
      field: part.spec.field, label: part.spec.label, length: part.spec.length,
      text: part.text, start: part.start, end: part.end
    };
  }

  function describeRoc(entry) {
    var text = entry.rocs.length > 1
      ? entry.rocs.slice(0, -1).join(', ') + ' or ' + entry.rocs[entry.rocs.length - 1]
      : entry.rocs[0];
    if (entry.rocWhy === 'split') text += ' (depends on district)';
    if (entry.rocWhy === 'unconfirmed') text += ' (confirm on MCA)';
    return { offices: entry.rocs.slice(), certain: !entry.rocWhy, text: text };
  }

  function checkCin(value, yearMax) {
    var parts = splitCin(value).parts;
    var errors = [];
    var notes = [];
    var good = {};

    if (value.length !== CIN_LENGTH) {
      var off = value.length - CIN_LENGTH;
      errors.push(error('length',
        'Has ' + plural(value.length, 'character') + ', needs ' + CIN_LENGTH + ' (' + Math.abs(off) + (off < 0 ? ' too few' : ' too many') + ').',
        null, null));
    }
    parts.forEach(function (part) {
      var found = shapeErrors(part);
      if (!found.length) found = valueErrors(part, yearMax);
      if (!found.length) good[part.spec.field] = part.text;
      errors = errors.concat(found);
    });

    var state = good.state ? codes.STATES[good.state] : null;
    var type = good.type ? codes.TYPES[good.type] : null;
    var year = good.year ? Number(good.year) : null;

    if (year !== null && year < LIMITED_LIABILITY_YEAR) {
      notes.push('Year is before 1857, when the Joint Stock Companies Act brought limited liability to India. Worth double-checking.');
    }
    if (good.listing === 'L' && type && type.private) {
      notes.push('Marked listed (L), but ' + good.type + ' is a private company type. Worth double-checking.');
    }
    if (type && type.note) notes.push(type.note);

    return {
      errors: errors,
      notes: notes,
      suggestion: errors.length ? suggestCin(parts, yearMax) : null,
      parts: parts.map(describePart),
      details: {
        entity: 'Company',
        listing: good.listing ? (good.listing === 'L' ? 'Listed' : 'Unlisted') : null,
        industryCode: good.industry || null,
        stateCode: good.state || null,
        state: state ? state.state : null,
        roc: state ? describeRoc(state) : null,
        year: year,
        typeCode: good.type || null,
        type: type ? type.name : null,
        registrationNumber: good.registration || null
      }
    };
  }

  // ---------- Checking one LLPIN ----------

  // Where the letters end and the digits begin.
  function splitLlpin(text) {
    var dash = text.indexOf('-');
    if (dash !== -1) return { letters: text.slice(0, dash), digits: text.slice(dash + 1).replace(/-/g, ''), hyphen: true };
    // No hyphen. Three letters is the rule, unless the letters clearly stop
    // earlier or run on.
    var run = /^[A-Z]*/.exec(text)[0].length;
    var cut = run === 0 ? Math.min(3, text.length) : run;
    if (run > 3 && text.length === 7) cut = 3; // AAAO123: an O typed for a zero.
    if (run < 3 && text.length === 7) cut = 3; // A1A1234: a digit among the letters.
    return { letters: text.slice(0, cut), digits: text.slice(cut), hyphen: false };
  }

  function checkLlpin(text) {
    var split = splitLlpin(text);
    var value = split.letters + '-' + split.digits;
    var notes = split.hyphen ? [] : ['The missing hyphen was added.'];
    var digitsStart = split.letters.length + 2;
    var parts = [
      {
        spec: { field: 'letters', label: 'Letter part', length: 3, type: 'letter' },
        text: split.letters, start: 1, end: split.letters.length
      },
      {
        spec: { field: 'digits', label: 'Number part', length: 4, type: 'digit' },
        text: split.digits, start: digitsStart, end: digitsStart + split.digits.length - 1
      }
    ];
    var errors = shapeErrors(parts[0]).concat(shapeErrors(parts[1]));

    var suggestion = null;
    if (errors.length && split.letters.length === 3 && split.digits.length === 4) {
      var fixed = split.letters.replace(/\d/g, function (d) { return has(DIGIT_TO_LETTERS, d) ? DIGIT_TO_LETTERS[d][0] : d; }) +
        '-' + split.digits.replace(/[A-Z]/g, function (c) { return has(LETTER_TO_DIGIT, c) ? LETTER_TO_DIGIT[c] : c; });
      if (/^[A-Z]{3}-\d{4}$/.test(fixed)) suggestion = fixed;
    }

    return {
      value: value,
      errors: errors,
      notes: notes,
      suggestion: suggestion,
      parts: parts.map(describePart),
      // An LLPIN is a serial number. It carries no state, year or type.
      details: { entity: 'LLP', listing: null, industryCode: null, stateCode: null, state: null, roc: null, year: null, typeCode: null, type: null, registrationNumber: null }
    };
  }

  // ---------- Finding the numbers in a messy line ----------

  // A CIN, allowing spaces, hyphens, dots, slashes or underscores BETWEEN its
  // parts. Not inside a part: "...PTC02941 7" is a short CIN followed by
  // something else, and joining the 7 would invent a valid number.
  var CIN_ANYWHERE = new RegExp(
    '(^|[^A-Z0-9])(' +
    ['[LU]', '\\d{5}', '[A-Z]{2}', '\\d{4}', '[A-Z]{3}', '\\d{6}'].join('[ ./_-]{0,3}') +
    ')(?![A-Z0-9])', 'g');
  var GLUED_CINS = /([LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6})(?=[LU]\d{5}[A-Z]{2})/g;
  var LLPIN_HYPHENATED = /(^|[^A-Z0-9-])([A-Z]{3} ?- ?\d{4})(?![A-Z0-9-])/g;
  var LLPIN_PLAIN = /^[A-Z]{3}\d{4}$/;
  var LABEL = /(^|[^A-Z0-9])(CIN|LLPIN)(?: ?(?:NO|NUMBER|NUM))?[ .:=#-]+(?=[A-Z0-9])/g;
  var HEADER_WORDS = ['CIN', 'CINS', 'LLPIN', 'LLPINS', 'NO', 'NOS', 'NUMBER', 'NUMBERS', 'COMPANY', 'LLP', 'OF', 'OR', 'AND', 'THE'];
  var MONTH_YEAR = /^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)-?(19|20)\d{2}$/;

  // How far a near-miss may be from a real CIN and still be treated as one.
  // Each missing or extra character costs 3, each wrong character 1 or 2.
  var NEAR_CIN_COST = 12;

  function looksLikeBrokenCin(text) {
    if (text.length < 8 || text.length > 30) return false;
    if (LOOKALIKES.some(function (l) { return l.pattern.test(text); })) return false;
    if (/^[LU]\d{5}[A-Z]{2}/.test(text)) return true; // Cut off part-way.
    return text.length >= 15 && /\d/.test(text) && splitCin(text).cost <= NEAR_CIN_COST;
  }

  // How many corrections a token needs to become an LLPIN, or null if it is
  // nothing like one.
  function llpinDistance(text) {
    if (!/^[A-Z0-9]{1,6}-?[A-Z0-9]{1,8}$/.test(text) || !/[A-Z]/.test(text) || !/\d/.test(text)) return null;
    if (MONTH_YEAR.test(text) || LOOKALIKES.some(function (l) { return l.pattern.test(text); })) return null;
    var s = splitLlpin(text);
    var wrong = s.letters.replace(/[A-Z]/g, '').length + s.digits.replace(/\d/g, '').length;
    return Math.abs(s.letters.length - 3) + Math.abs(s.digits.length - 4) + wrong;
  }

  function squash(text) { return text.replace(/[^A-Z0-9]/g, ''); }

  /*
   * Returns the numbers found in one cleaned line: [{ kind, text, spaced }].
   * Certain matches win. Guesses are only made when there are none, so that
   * names, PANs and client codes in the other columns are not reported.
   */
  function findNumbers(line) {
    var found = [];

    // "CIN:" and "LLPIN:" labels say what the next number is meant to be.
    // Undo labels glued to the number first.
    line = line
      .replace(/(^|[^A-Z0-9])LLPIN(?=[A-Z]{3}-?\d)/g, '$1LLPIN ')
      .replace(/(^|[^A-Z0-9])CIN(?=[LU]\d)/g, '$1CIN ')
      .replace(GLUED_CINS, '$1\t');
    var labelled = null;
    var rest = line.replace(LABEL, function (match, before, label, offset) {
      if (!labelled) labelled = { kind: label, text: line.slice(offset + match.length).split(/[\t,;|"()]/)[0].trim() };
      return before + '\t';
    });

    rest = rest.replace(CIN_ANYWHERE, function (match, before, text, offset) {
      found.push({ kind: 'CIN', text: squash(text), spaced: /[^A-Z0-9]/.test(text), at: offset });
      return before + '\t' + ' '.repeat(Math.max(0, match.length - before.length - 1));
    });

    var cells = rest.split(/[\t,;|"()]+/).map(function (c) { return c.trim(); }).filter(Boolean);
    var tokens = rest.split(/[^A-Z0-9-]+/).map(function (t) { return t.replace(/^-+|-+$/g, ''); }).filter(Boolean);
    var alone = tokens.length === 1;

    // LLPINs are issued alphabetically from AAA, so real ones start with A.
    // That is used only to tell an LLPIN from things like INV-2023 when a line
    // holds other text. On its own line, any three letters are accepted.
    rest.replace(LLPIN_HYPHENATED, function (match, before, text, offset) {
      text = text.replace(/ /g, '');
      if (MONTH_YEAR.test(text)) return;
      if (text[0] === 'A' || cells.length === 1 && squash(cells[0]) === squash(text)) {
        found.push({ kind: 'LLPIN', text: text, at: offset });
      }
    });
    if (found.length) {
      // A broken number next to a good one still has to be reported.
      tokens.forEach(function (t) {
        if (looksLikeBrokenCin(squash(t))) {
          found.push({ kind: 'CIN', text: squash(t), spaced: t !== squash(t), at: rest.indexOf(t) });
        } else if (/^A[A-Z]{2}-/.test(t) && llpinDistance(t) === 1) {
          found.push({ kind: 'LLPIN', text: t, at: rest.indexOf(t) });
        }
      });
      return found.sort(function (a, b) { return a.at - b.at; });
    }

    // Nothing certain. Trust a label if there is one.
    if (labelled) {
      var first = labelled.text.split(/ +/)[0];
      var whole = squash(labelled.text);
      var isLookalike = LOOKALIKES.some(function (l) { return l.pattern.test(squash(first)); });
      if (labelled.kind === 'CIN') {
        if (looksLikeBrokenCin(whole) && !looksLikeBrokenCin(squash(first))) return [{ kind: 'CIN', text: whole, spaced: true }];
        if (/\d/.test(first) && !isLookalike) return [{ kind: 'CIN', text: squash(first) }];
      } else {
        var full = /^([A-Z]{3}) ?-? ?(\d{4})(?![A-Z0-9])/.exec(labelled.text);
        if (full) return [{ kind: 'LLPIN', text: full[1] + full[2] }];
        var near = llpinDistance(whole);
        if (near !== null && near <= 3 && !/-/.test(first)) return [{ kind: 'LLPIN', text: whole }];
        if (/\d/.test(first) && !isLookalike) return [{ kind: 'LLPIN', text: first.replace(/[^A-Z0-9-]/g, '') }];
      }
    }

    // Broken CINs: single tokens first, then a cell with spaces in the number.
    var broken = tokens.filter(function (t) { return looksLikeBrokenCin(squash(t)); });
    if (broken.length) return broken.map(function (t) { return { kind: 'CIN', text: squash(t), spaced: t !== squash(t) }; });
    var brokenCells = cells.map(squash).filter(looksLikeBrokenCin);
    if (brokenCells.length) return brokenCells.map(function (t) { return { kind: 'CIN', text: t, spaced: true }; });

    // LLPIN without its hyphen: a cell of its own ("AAA 1234"), or a token.
    var plain = cells.map(squash).concat(tokens).filter(function (t) { return LLPIN_PLAIN.test(t) && !MONTH_YEAR.test(t); });
    plain = plain.filter(function (t, i) { return plain.indexOf(t) === i; });
    var likely = plain.filter(function (t) { return t[0] === 'A'; });
    if (likely.length) return likely.map(function (t) { return { kind: 'LLPIN', text: t }; });
    if (plain.length && cells.length === 1 && squash(cells[0]) === plain[0]) return [{ kind: 'LLPIN', text: plain[0] }];

    // PAN, GSTIN or DIN, and nothing better on the line.
    for (var i = 0; i < LOOKALIKES.length; i++) {
      var hit = cells.map(squash).concat(tokens).filter(function (t) { return LOOKALIKES[i].pattern.test(t); })[0];
      if (hit) return [{ kind: LOOKALIKES[i].kind, text: hit }];
    }

    // Broken LLPIN: the closest token, with more benefit of the doubt when it
    // is the only thing on the line.
    var closest = null;
    tokens.forEach(function (t) {
      var distance = llpinDistance(t);
      if (distance === null || distance > (alone ? 3 : 2)) return;
      if (!alone && t[0] !== 'A') return;
      if (!closest || distance < closest.distance) closest = { distance: distance, text: t };
    });
    return closest ? [{ kind: 'LLPIN', text: closest.text }] : [];
  }

  // A heading row copied from a spreadsheet, such as "Company Name | CIN".
  function isHeader(line) {
    return !/\d/.test(line) && line.split(/[\t,;|]+/).some(function (cell) {
      var words = cell.split(/[^A-Z]+/).filter(Boolean);
      return /\b(CIN|LLPIN)S?\b/.test(cell) && words.every(function (w) { return HEADER_WORDS.indexOf(w) !== -1; });
    });
  }

  // ---------- Public functions ----------

  function makeRow(lineNumber, input, number, yearMax) {
    var row = {
      line: lineNumber, input: input, kind: number.kind, value: number.text, valid: false,
      errors: [], notes: [], suggestion: null, duplicateOf: null, details: null, parts: []
    };
    if (number.kind === 'CIN' || number.kind === 'LLPIN') {
      var result = number.kind === 'CIN' ? checkCin(number.text, yearMax) : checkLlpin(number.text);
      if (result.value) row.value = result.value;
      row.errors = result.errors;
      row.notes = result.notes;
      if (number.spaced) row.notes.unshift('Spaces or punctuation inside the number were removed.');
      row.suggestion = result.suggestion;
      row.details = result.details;
      row.parts = result.parts;
      row.valid = !row.errors.length;
    } else {
      var known = LOOKALIKES.filter(function (l) { return l.kind === number.kind; })[0];
      row.errors = [error('kind', known ? known.message
        : 'No CIN or LLPIN found. A CIN has 21 characters, and an LLPIN looks like AAA-1234.', null, null)];
    }
    return row;
  }

  /*
   * options.yearMax overrides the latest accepted year (used by the tests).
   */
  function parseBulk(text, options) {
    var yearMax = (options && options.yearMax) || YEAR_MAX;
    var rows = [];
    var firstSeen = new Map();
    var headersSkipped = 0;

    String(text == null ? '' : text).split(/\r\n|[\r\n\u2028\u2029]/).forEach(function (input, index) {
      var line = clean(input);
      if (!/[\p{L}\p{N}]/u.test(line)) return; // Blank, or only punctuation.
      var numbers = findNumbers(line);
      if (!numbers.length) {
        if (isHeader(line)) { headersSkipped++; return; }
        numbers = [{ kind: 'UNKNOWN', text: input.trim() }];
      }
      numbers.forEach(function (number) {
        var row = makeRow(index + 1, input, number, yearMax);
        if (row.kind === 'CIN' || row.kind === 'LLPIN') {
          if (firstSeen.has(row.value)) {
            row.duplicateOf = firstSeen.get(row.value);
            row.notes.push(row.duplicateOf === row.line ? 'Repeated on this line.' : 'Same as line ' + row.duplicateOf + '.');
          } else {
            firstSeen.set(row.value, row.line);
          }
        }
        rows.push(row);
      });
    });

    var count = function (test) { return rows.filter(test).length; };
    return {
      rows: rows,
      summary: {
        total: rows.length,
        valid: count(function (r) { return r.valid; }),
        invalid: count(function (r) { return !r.valid; }),
        companies: count(function (r) { return r.kind === 'CIN'; }),
        llps: count(function (r) { return r.kind === 'LLPIN'; }),
        duplicates: count(function (r) { return r.duplicateOf !== null; }),
        headersSkipped: headersSkipped
      }
    };
  }

  var api = { parseBulk: parseBulk, YEAR_MIN: YEAR_MIN, YEAR_MAX: YEAR_MAX };
  root.CinParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
