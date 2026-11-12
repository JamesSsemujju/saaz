# Saaz and six UX laws (12 Nov 2026)

Six laws from a talk on interface psychology, checked against Saaz on a phone (390 and 360 wide, the full demo journey) and in
the code. Six changes made, each proved by `tests/browser_ux_laws_test.py` (27 checks at 390, 23 at 1280, steady over 5 runs).
Labels: Certain (measured or read in the code), Likely.

## What changed

| Law | Found (before) | Change | Proof |
|---|---|---|---|
| Choice overload, and important news in the wrong place | Seller's car page: an offer sat about 1.5 phone screens down, under 12 demand tiles and the offer rules form. Before the car was live, 12 tiles of zeros and a rules form that couldn't apply yet (Certain, screenshots) | "Waiting for you" at the top: offers to answer, an agreed deal to arrange, a garage that has written (tap to jump to it). Demand only once buyers can see the car; offer rules only when live or about to be. The car's history folds away; the inspection list stays open while an inspection is under way | Order, presence and absence checked by position on the page |
| Banner blindness | "Saaz will never ask you to pay into a personal mobile money number" only in the footer and on the car page, not on the deal page, where people agree and pay (Certain) | A Saaz entry in the deal's own history, styled like the others, for buyer and seller. Negotiating: no deposit for a car you haven't seen. Agreed: match the chassis number and the logbook first. Wording from the Buying safely page, with a link to it | Text, place and plain styling checked |
| Closure | At 360 x 740 the photo hero was taller than the screen: Search was below the fold and nothing showed there was more (Certain) | Phones only: photo cropped to 2:1, the search two fields a row (as on the marketplace), less padding. Search and all three ways to search fit, and the white edge of Latest cars shows | Measured at 360 x 740 and 390 x 844 |
| Fill in what you know | Prices typed as 9 bare digits in the sell form, Change price, offers, counters and minimums. A zero too many is a 10x mistake (Certain) | Every money field echoes "UGX 128,000,000 (128 million)" while typing | 128000000 and 12800000 checked |
| Uniform connectedness | Progress was 5 separate bars; the step the car waits on had the darkest bar, so a live car looked as if the deal was agreed. The deal page had no path at all (Certain) | One joined line with a dot per step: filled when done, a ring for the step waited on, pale ahead. The deal page has its own path: Offer, Both agree, See the car and pay, Sold | Classes, joined line and dot styles checked |
| Figure and ground | Behind a pop-up the page kept 4.5:1 contrast (Certain, computed: ink on white under a 55% shade) | Shade 72%: about 2.5:1 | Backdrop colour checked |

Also: the build no longer ships the stylesheet's comments. They stay in `src/styles` and were a third of the file. The
stylesheet went from 27.4 KB to 18.3 KB compressed (Certain), back inside its 27 KB budget with room to spare. No budget was raised.

## Not changed, and why

- Already right: car photo thumbnails cut off the 4th photo; Ask Saaz shows 28% of the next car; the VIN look-up fills make, model and year; the marketplace has 3 filters; seller status messages look like content.
- The top menu cuts "Track an inspection" at 390: that is the peek working.
- "Ask for a price in millions" (typing 128m): phone number keypads have no letters, so the echo does the job instead.
- Explore cars shows 24 of 26 options faded: James decides (it also advertises importing).
- The jam study (24 jams vs 6) failed to repeat in larger studies (Likely: Scheibehenne and colleagues, 2010). The changes above rest on the screenshots, not on it.
