/*
 * codes.js - lookup tables for CIN decoding. Data only, no logic.
 *
 * MCA does not publish a specification of the CIN, so these tables come from
 * published code lists checked against company records on public directories
 * (last checked 2 January 2027). When MCA adds a code, add one line here.
 *
 * Comments mark codes that are legacy or not fully confirmed.
 * A code with no comment was seen on real company records.
 */
(function (root) {
  'use strict';

  /*
   * Characters 7-8 of a CIN: the state, or in some cases one specific ROC.
   *
   * state  Name shown to the user.
   * rocs   ROC offices that may hold the company. More than one means the
   *        CIN alone cannot settle it; rocWhy then says why:
   *          'split'       the state is divided between ROCs by district
   *          'unconfirmed' published sources disagree or only one covers it
   */
  var STATES = {
    AN: { state: 'Andaman and Nicobar Islands', rocs: ['Kolkata', 'Chennai'], rocWhy: 'unconfirmed' }, // ROC: sources disagree.
    AP: { state: 'Andhra Pradesh', rocs: ['Vijayawada'] }, // Also on pre-2014 CINs of companies now in Telangana.
    AR: { state: 'Arunachal Pradesh', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: sources disagree for all seven north-east states.
    AS: { state: 'Assam', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: as AR.
    BR: { state: 'Bihar', rocs: ['Patna'] },
    CH: { state: 'Chandigarh', rocs: ['Chandigarh'] },
    CT: { state: 'Chhattisgarh', rocs: ['Bilaspur'] }, // ROC: most sources say Bilaspur, one says Gwalior.
    DC: { state: 'Delhi', rocs: ['Delhi-II'] }, // New code, from 16 Feb 2026.
    DD: { state: 'Daman and Diu', rocs: ['Goa', 'Ahmedabad'], rocWhy: 'unconfirmed' }, // ROC: sources disagree.
    DL: { state: 'Delhi', rocs: ['Delhi-I', 'Delhi-II'], rocWhy: 'split' },
    DN: { state: 'Dadra and Nagar Haveli', rocs: ['Ahmedabad'] },
    GA: { state: 'Goa', rocs: ['Goa'] },
    GJ: { state: 'Gujarat', rocs: ['Ahmedabad'] },
    HP: { state: 'Himachal Pradesh', rocs: ['Shimla', 'Chandigarh'], rocWhy: 'unconfirmed' }, // ROC: sources disagree.
    HR: { state: 'Haryana', rocs: ['Haryana (at Chandigarh)'] }, // Own ROC from 16 Feb 2026; earlier under ROC Delhi.
    JH: { state: 'Jharkhand', rocs: ['Ranchi'] },
    JK: { state: 'Jammu and Kashmir', rocs: ['Jammu'] }, // Also on some older Ladakh companies.
    KA: { state: 'Karnataka', rocs: ['Bengaluru'] },
    KL: { state: 'Kerala', rocs: ['Ernakulam'] },
    LD: { state: 'Lakshadweep', rocs: ['Ernakulam'] },
    LH: { state: 'Ladakh', rocs: ['Jammu'] }, // "LH", not the "LA" used elsewhere for Ladakh.
    ME: { state: 'Maharashtra', rocs: ['Nagpur'] }, // New code, from 16 Feb 2026. Confirmed on several ROC Nagpur companies.
    MH: { state: 'Maharashtra', rocs: ['Mumbai-I', 'Mumbai-II', 'Nagpur', 'Pune'], rocWhy: 'split' },
    ML: { state: 'Meghalaya', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: as AR.
    MN: { state: 'Manipur', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: as AR.
    MP: { state: 'Madhya Pradesh', rocs: ['Gwalior'] },
    MR: { state: 'Maharashtra', rocs: ['Mumbai-II'] }, // New code, from 16 Feb 2026.
    MZ: { state: 'Mizoram', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: as AR.
    NL: { state: 'Nagaland', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: as AR.
    OD: { state: 'Odisha', rocs: ['Cuttack'] },
    OR: { state: 'Odisha', rocs: ['Cuttack'] }, // Legacy: new companies get OD. Older CINs still carry OR.
    PB: { state: 'Punjab', rocs: ['Chandigarh'] },
    PN: { state: 'Maharashtra', rocs: ['Pune'] },
    PY: { state: 'Puducherry', rocs: ['Puducherry', 'Chennai'], rocWhy: 'unconfirmed' }, // ROC: sources disagree.
    RJ: { state: 'Rajasthan', rocs: ['Jaipur'] },
    SK: { state: 'Sikkim', rocs: ['Kolkata-I'], rocWhy: 'unconfirmed' }, // ROC: only one source covers it. Some Sikkim companies carry WB.
    TG: { state: 'Telangana', rocs: ['Hyderabad'] }, // Legacy: new companies get TS. Older CINs still carry TG.
    TN: { state: 'Tamil Nadu', rocs: ['Chennai'] },
    TR: { state: 'Tripura', rocs: ['Shillong', 'Guwahati'], rocWhy: 'unconfirmed' }, // ROC: as AR.
    TS: { state: 'Telangana', rocs: ['Hyderabad'] },
    TZ: { state: 'Tamil Nadu', rocs: ['Coimbatore'] },
    UP: { state: 'Uttar Pradesh', rocs: ['Uttar Pradesh-I (Kanpur)', 'Uttar Pradesh-II (Noida)'], rocWhy: 'split' },
    UR: { state: 'Uttarakhand', rocs: ['Dehradun'] }, // Legacy: new companies get UT. Older CINs still carry UR.
    UT: { state: 'Uttarakhand', rocs: ['Dehradun'] },
    UW: { state: 'Uttar Pradesh', rocs: ['Uttar Pradesh-II (Noida)'] }, // New code, from 16 Feb 2026.
    WB: { state: 'West Bengal', rocs: ['Kolkata-I', 'Kolkata-II'], rocWhy: 'split' },
    WR: { state: 'West Bengal', rocs: ['Kolkata-II'] } // New code, from 16 Feb 2026.
  };

  // Codes people write by habit that are not CIN codes, mapped to the right one.
  var STATE_HINTS = {
    CG: 'Chhattisgarh uses CT.', // CT was still being issued in 2024, and no CG company was found.
    LA: 'Ladakh uses LH.',
    UK: 'Uttarakhand uses UT (or UR on older CINs).'
  };

  /*
   * Characters 13-15 of a CIN: the company type.
   *
   * name     Name shown to the user.
   * private  true for private-company types, which should not be listed.
   * note     Optional note shown with the result.
   */
  var TYPES = {
    PTC: { name: 'Private limited company', private: true },
    PLC: { name: 'Public limited company' },
    OPC: { name: 'One person company', private: true },
    NPL: { name: 'Not-for-profit company (Section 8)' }, // Section 25 under the 1956 Act.
    FTC: { name: 'Private company, subsidiary of a foreign company', private: true },
    GOI: { name: 'Central government company' },
    SGC: { name: 'State government company' },

    // Rare. The code and "public" are confirmed, the rest is not. Most guides
    // say "financial lease company", but companies carrying it include a steel
    // maker (Essar Steel) and Toyota Financial Services, which fits the other
    // published meaning, "public subsidiary of a foreign company", better.
    FLC: {
      name: 'Public limited company (FLC)',
      note: 'FLC is a rare public company code. Guides disagree on whether it means a financial lease company or a subsidiary of a foreign company.'
    },

    GAP: { name: 'Public company limited by guarantee' }, // Rare. Some guides expand it as "General Association Public".
    GAT: { name: 'Private company limited by guarantee', private: true }, // Rare. Some guides expand it as "General Association Private".
    ULL: { name: 'Public company with unlimited liability' }, // Rare. Meaning confirmed by several sources.
    ULT: { name: 'Private company with unlimited liability', private: true } // Rare. Meaning confirmed by several sources.
  };

  // Things people type where a type code belongs.
  var TYPE_HINTS = {
    LLP: 'An LLP has an LLPIN, not a CIN.',
    LTD: 'A public limited company uses PLC.',
    PVT: 'A private limited company uses PTC.'
  };

  var api = {
    STATES: STATES,
    STATE_HINTS: STATE_HINTS,
    TYPES: TYPES,
    TYPE_HINTS: TYPE_HINTS
  };

  root.CinCodes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
