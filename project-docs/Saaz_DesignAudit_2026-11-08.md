# Design and UX audit: guide, For you, one-form pages (8 Nov 2026)

Run with audit-suite `audit-as-design-eng` and `audit-as-ux-eng`, after James asked whether the UI skills were followed. They weren't: the Skills doc lists audit-suite "with every UI change", and it was not run on the guide or For you before they were shipped. Pages checked at 390 and 1280 px on the local stack.

## Design engineering

Verdict before fixes: NEEDS REWORK. After: APPROVE (checks below pass).

| # | Issue | Fix |
|---|---|---|
| 1 | Pills: answers in the guide strip and on For you, a dashed "Edit answers" pill | Plain words with a dot between; on a laptop a pinned list with each answer's name; Edit answers is the text link |
| 2 | Answer options as 12 px rounded boxes, unlike the square options on sign-up | The same square options (2 px, field border, navy when chosen) |
| 3 | "Keep this" in a grey panel | A hairline and the serif title |
| 4 | Checklist circles | DONE and TO DO in small capitals |
| 5 | Two solid bars in view (Done and Send) | Send is the text link |
| 6 | Guide and For you forced a white page; every other app page is the soft grey | Same page colour; the pinned strip and answer box share it |
| 7 | Name clashes: `.split` and `.chips` already existed (components.css). Redefining `.split` made the inspection checklist on Sell a car 16 px wide columns; `.chips span` made answer hints bold navy; `.checklist` was the garage's inspection checklist | Reused the existing `.split` (6 + 6); renamed `.chips` to `.picks` and the seller list to `.sellplan`; `tools/ci/css_names.py` now fails any new clash |
| 8 | One-form pages (sign in, create account, passwords, Verify, Track, For you's start) left about 60% of a laptop screen empty | Two columns: the form on the left, beside it Saaz's own photo, what an account gives, or the look-up's answer (see Art direction addendum) |

Dark mode: Saaz has no dark theme (Certain, tokens.css), so nothing to check. Motion: transform and opacity only, under 300 ms, reduced motion respected (Certain, guide.css).

## UX

Verdict: APPROVE WITH CHANGES (done).

| # | Issue | Fix |
|---|---|---|
| 1 | On a laptop the guide's strip cut answers off after the third | Answers listed in full beside the conversation |
| 2 | Verify and Track showed their answer under the form, below the fold on a laptop | The answer appears beside the form, replacing the explainer |
| 3 | Sign-up gave no reason to make an account | Three numbered points beside the form (For you; save cars and offers; sell with a plan), under the form on a phone |
| 4 | Account page: four sections in a 560 px column | Two columns on a laptop |

Journey map (guide): trigger (Home, Buy cars, Sell a car, sign-up) OK · one question at a time, tap or type OK · typed answer not understood: said plainly, nothing saved OK · leave and return: thread rebuilt, same question OK · change any answer from the strip or summary OK · summary, Looks good OK · result in the thread, then For you OK.

## Checks that now hold this

- `tests/browser_guide_test.py`: on every guide and For you screen, no pills, no rounded boxes, no panels in a colour other than the page's, at most one solid bar in view; the one-form layout at both widths; Verify's answer in the side.
- `tools/ci/css_names.py` in the static gate: no stylesheet takes a class name another one styles.

## 9 Nov 2026: the space under Sign in

James: use the space below for trusted garages, reviews and quick finds. Built as one band under the form and photo, on the same edges, three equal columns on a laptop (4 + 4 + 4), stacked after the form on a phone. Everything comes from what is on Saaz now: certified garages (ordered by current reports on cars for sale), the latest current inspection reports as issued, and quick finds built from the cars on sale with their counts. Saaz has no buyer reviews, so "reviews" are the garages' inspection reports; nothing is written in. A column with nothing to show is left out; with no data the band stays hidden. Hairlines, plain lines, status words in small capitals, no cards or pills. Held by tests/browser_trustband_test.py.
