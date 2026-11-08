# Saaz guided journeys: Let Saaz guide you, and For you

8 Nov 2026. Part 30 (database), `src/scripts/app-guide.js`, `src/styles/guide.css`. Reference: James's Tourly video ("Codex kills the boring form").

Labels: Certain (seen or tested), Likely, Guess.

## 1. How Saaz worked before (audited 8 Nov 2026)

| Moment | Before | Problem |
|---|---|---|
| Arriving | Home: headline, search (make, body, price), quick links, latest cars, Explore by body and make. Buy cars: filters, Ask Saaz (type what you want) | Everything assumes you can name what you want. Nothing for someone who can't decide (Certain) |
| Sign-up | Name, email, mobile, password, and "I'm here to Buy / Sell" | Buy-and-sell people had to pick one. The answer only set which area opened (Certain) |
| After sign-up | Buyer: Buy cars. Seller: My cars, empty | An empty My cars with "List a car" pushes someone who isn't ready straight into a form (Certain) |
| Sign in | Lands on Buy cars (buyer) or My cars (seller) | Same page for everyone, whatever they came for (Certain) |
| Seller help | Sell a car page: a try-it card (make, model, year, mileage, price kept on the phone, fills the form), how it works, costs, FAQ | Good for people ready to list. Nothing that turns "I'm not ready yet" into a plan (Certain) |
| Saved cars | Save on a car page; Saved = Buy cars with a filter | Works (Certain) |
| Prices | What's selling: real sold prices per model | A seller has to find it themselves (Certain) |
| Garages, admins | Their own areas | Work tools, not discovery (Certain) |

## 2. The reference, and what Saaz takes from it

The video replaces a step-by-step form with a conversation:
- an agent asks one thing at a time; answers are tapped (pills under the question) or typed in a box pinned at the bottom;
- each answer appears as the person's reply in the thread;
- a strip pinned at the top shows progress and every answer so far, each tappable to change;
- a person can correct an earlier answer at any point;
- a summary of everything told, with an edit button on each line, then "Looks good";
- the result is built in front of them and shown in the thread ("the aha moment"), with the next action.

What Saaz keeps: all of the above. What Saaz doesn't copy: the brand, the AI agent (Saaz uses plain rules for typed answers so the same words always mean the same thing and nothing costs money per answer), and the start with an email box (the marketplace stays open without an account; see 3).

## 3. Decisions: replace, improve, complement, keep

| Existing | Decision | Why |
|---|---|---|
| Sign-up "Buy / Sell" | Improved: "Buy / Sell / Both", and the answer becomes the person's goal | One account does both; the goal feeds the guide so it isn't asked again |
| Seller lands on an empty My cars after sign-up | Replaced: lands in the guide (skippable). Someone who came from "Start selling" still goes straight to the listing form | A seller not ready to list gets a plan, not a form |
| Buyer lands on Buy cars after sign-in | Improved: a buyer whose goals Saaz has lands on For you; anyone going somewhere specific still lands there; sellers still land on My cars; nobody is forced into the guide | Returning people see what fits them |
| Home, Buy cars, Sell a car | Complemented: one line each, "Can't decide which car is right for you? Let Saaz guide you", "Not ready yet? Let Saaz guide you towards a fair sale". The marketplace stays open with no sign-up | Guidance for those who want it, nothing in the way for those who don't |
| Ask Saaz | Kept and linked | For people who can say what they want in words. The guide is for people who can't yet |
| Try-it card on Sell a car | Kept; the guide writes to the same store | The listing form fills in from either |
| Saved | Kept; saved cars also show on For you | |
| Filters, Explore, car pages, listing form, inspections, offers | Kept unchanged | They work; the guide leads to them |
| Garage and Admin | Kept out of the guide | Work tools. Admins get one useful thing: totals of what buyers want, beside Import requests, to plan sourcing |
| "Have you listed it elsewhere?" (suggested question) | Not asked | Nothing in Saaz would change with the answer |

Account creation stays a form (not done in the chat): email confirmation, password managers and the existing security checks rely on it. The guide works fully before an account; the answers move to the account when one is made.

## 4. Journeys now

```
Visitor ─ Home / Buy cars / Sell a car ─ "Let Saaz guide you" ─► Guide (conversation, answers on this phone)
                                                                    └► summary ─ Looks good ─► result in the thread ─► For you
                                                                         └► "Keep this": Create an account ─► answers move to the account ─► For you
Sign-up (Buy / Sell / Both) ─► Guide, the goal already answered ─ Skip ─► Buy cars or My cars
              └ from "Start selling" ─► listing form (unchanged)
Sign-in ─► where they were going │ buyer with goals: For you │ buyer without: Buy cars │ seller: My cars │ garage: Garage
Returning to the guide ─► the conversation so far and the question where they stopped (any device, once signed in)
Change goals ─► For you "Change", My account "Change what you're here to do", or tap any answer ─► only that question, or the new questions a new goal adds
```

The guide's questions depend on the answers:

| Who | Questions (all skippable except the goal and the stage) |
|---|---|
| Buyer who knows what they want | makes (tap) and model (type), budget, gearbox, place, when |
| Buyer who can't decide | what the car will mostly do, body types (picked from the uses, changeable), budget, what matters most (up to two), gearbox, place, when |
| Just looking | what it will do, body types, budget, what matters most, gearbox, place (never asked when) |
| Any buyer, when some cars on sale aren't inspected | inspected only, or all cars |
| Seller ready or preparing | the car in one typed line (make, model, year, mileage), condition, what they have ready, when |
| Seller who wants to know what it's worth | the car only |
| Both | selling questions first, then buying |

## 5. What is stored (part 30)

One row per account in `user_goals`: buying, selling, buyer answers, seller answers, the question to resume at, when it was first finished, and the last 20 changes of goal or stage. Only listed answers of the right type and size are kept (the database drops anything else). Read and written only through `my_goals()` and `save_goals()`, by the person themselves. The table has row security on and no other access. `admin_goal_summary()` gives admins totals with no names, hiding groups under 3.

Goals never touch roles, admins, garages, listings or profiles. Choosing to sell gives no right an account didn't have (tested).

A visitor's answers stay in the browser (`saaz-goals`) until they make an account or sign in, then move to the account and are removed from the browser. Signing out removes any copy. If part 30 isn't live yet, a signed-in person's answers stay in the browser (the site works either way).

## 6. How the answers change Saaz

| Answer | Effect |
|---|---|
| Goal | For you has a buying part, a selling part, or both (order follows the area they're in) |
| Buyer stage | Ready: one list of best matches and steps to offer. Can't decide: matches side by side by body type, with price ranges. Just looking: everything, with research steps |
| Budget, body types, makes, model, gearbox, inspected only | Limits on which cars show (the same cars as Buy cars) |
| Place, what matters most | Order: their place first, then lowest price, lowest mileage, inspected first, newest, or smallest engine |
| Nothing fits | Cars that come close (20% over budget; body, gearbox and place dropped), then if none, "Ask Saaz to find it" (an import request with their answers) |
| Seller car | Real prices: Saaz sales of that model in 90 days and the same model on sale now; the listing form fills in |
| Seller stage | Ready: "Start your listing" first. Preparing: a checklist and an optional draft, no push. Worth: prices only |
| What they have ready | The checklist ticks those items |
| When to sell | Selling in more than a month: told to wait before submitting, since a report lasts 60 days |
| Condition fair or needs work | Told buyers see the findings; fix or price for them |
| Landing | Buyers with goals land on For you after signing in |

## 7. Verified (8 Nov 2026, local stack, Chromium at 390 and 1280 px)

`tests/browser_guide_test.py` (68 checks at each width before the admin check was added), `tests/db_goals_test.py` (25), `tests/unit/guide.test.mjs` (7 matching tests), plus the existing suites (see the full-run result in the hand-over). Journeys: a visitor who knows what they want then signs up; a buyer who can't decide (typed budget, body types from uses, two priorities); just looking with every question skipped; leaving and coming back (same device) and changing an earlier answer from the strip; a seller ready to list (car typed in one line understood, plan, prices, form filled in); a seller preparing who leaves and continues on another device; buy and sell under one account; an existing user not forced in, then changing goals (history kept) and one answer; nothing fits, then nothing close and an import request; permissions unchanged; no sideways scroll; no script errors.

## 8. Not done or not verified

- Part 30 is not live. James runs `supabase/marketplace_30_goals.sql` in the SQL Editor after review. Until then the site keeps goals in the browser (tested path: `S.goalsOnAccount = false`, Likely fine; the automated tests run with part 30).
- The use-to-body-type table, budget bands and "close" rule are assumptions, at the top of app-guide.js.
- Typed answers use plain matching, not AI. Unusual wording gets "I didn't catch that" and the person taps instead.
- Email confirmation path for new accounts (live email) not tested here; the local stand-in signs people in at once.
