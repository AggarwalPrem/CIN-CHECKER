# CIN and LLPIN Checker

Paste a list of Indian company numbers (CINs) and LLP numbers (LLPINs) to check their format and see what each part means. Made for CAs, lawyers and business owners.

- Reads messy pastes: spreadsheet rows, labels like `CIN:`, lowercase letters and stray spaces.
- Explains every problem and marks the exact characters that are wrong.
- Flags duplicates, and recognises a PAN, GSTIN or DIN pasted by mistake.
- Lets you filter, search, copy the results or download them as a CSV.
- Runs entirely in your browser. Nothing you paste is sent anywhere.

> **A valid format does not confirm that a company or LLP exists or is active.** These numbers have no check digit, so a mistyped one can still pass. Always [check the status on MCA](https://www.mca.gov.in/content/mca/global/en/mca/master-data/MDS.html).

## Validation rules

### CIN

A CIN has 21 characters, for example `U51900KA2010PTC053234`.

| Characters | Part | Example | Rule |
| --- | --- | --- | --- |
| 1 | Listing letter | `U` | `L` (listed) or `U` (unlisted) |
| 2–6 | Industry code | `51900` | Five digits. Not checked against the NIC list |
| 7–8 | State code | `KA` | A known state or ROC code |
| 9–12 | Year | `2010` | 1850 to the current year |
| 13–15 | Company type | `PTC` | `PTC`, `PLC`, `OPC`, `NPL`, `FTC`, `GOI`, `SGC`, `FLC`, `GAP`, `GAT`, `ULL` or `ULT` |
| 16–21 | Registration number | `053234` | Six digits, not all zeros |

Some valid numbers carry a note because they are worth a second look: a year before 1857, a private company marked as listed, or the rare type `FLC`, whose meaning is disputed.

### LLPIN

An LLPIN is three letters, a hyphen and four digits, for example `AAB-9032`. If the hyphen is missing, the checker adds it and says so. An LLPIN does not contain a state, year or ROC.

### ROC codes added in 2026

Since 16 February 2026, some new companies get a code that points to one specific ROC:

| Code | State | ROC |
| --- | --- | --- |
| `DC` | Delhi | Delhi-II |
| `ME` | Maharashtra | Nagpur |
| `MR` | Maharashtra | Mumbai-II |
| `UW` | Uttar Pradesh | Uttar Pradesh-II (Noida) |
| `WR` | West Bengal | Kolkata-II |

`DL`, `MH`, `UP` and `WB` are still valid. Those states are split between ROCs by district, so the code alone cannot tell you which one applies, and the checker lists the possible offices. Where published sources disagree about a state's ROC, it says "confirm on MCA".

MCA does not publish a full specification of the CIN. The codes here come from published lists checked against company records, last reviewed on 2 January 2027. To add a new one, add a line to `js/codes.js`.

## Run it

Open `index.html` in a browser. There is nothing to install or build.

## Run the tests

Open `tests.html` in a browser. The tests run by themselves, and the line at the top says whether they all passed. Any failure shows what was expected and what came back.

If it says "Tests did not run", the scripts did not load. Keep `tests.html` in the same folder as `js/`.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page |
| `css/styles.css` | Styling. Brand colours are at the top |
| `js/codes.js` | State, ROC and company type codes |
| `js/parser.js` | Finds and checks the numbers. Does not touch the page |
| `js/app.js` | Shows the results, and handles copy and CSV |
| `tests.html` | Tests for the parser |
