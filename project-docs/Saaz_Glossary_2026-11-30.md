# Saaz glossary (30 Nov 2026)

The words Saaz uses, so test names, Build Assistant tags and code use the same language. Each term is taken from the docs named after it; when a doc changes, change this line too. Rules live in the database functions, not here.

## Marketplace

| Term | Means | Source |
|---|---|---|
| Listing | A car for sale. One active listing per VIN and per plate. Saaz-owned listings have no seller | data-model.md |
| Vehicle | One per VIN. A listing points to it | data-model.md |
| Listing states | draft → awaiting_review → review_booked → awaiting_approval → live → reserved → sold. Side states: changes_requested, rejected, withdrawn, re_review_due (review older than 60 days) | business-workflows.md |
| Seller | The account that lists a car | business-workflows.md |
| Buyer | Anyone who makes an offer on a live car | business-workflows.md |
| Garage | A certified garage that inspects cars inside Saaz. Statuses: applied, more_info, certified, rejected, suspended | business-workflows.md |
| Garage line | On submit, the nearest certified garage is put in play for the car (a conversation); pass, decline or a 24-hour time-out brings the next one | business-workflows.md |
| Conversation | A garage in play for one listing; garage and seller chat in its messages. Contacts are masked until agreement | data-model.md |
| Review (Saaz review, inspection report) | The garage's 12-check report on a car, with a number, version, fingerprint and verify code | data-model.md, business-workflows.md |
| Verify code | Lets anyone confirm a report is real and unchanged (Verify a report) | data-model.md, Art direction |
| Deal | An offer and what follows. States: negotiating, auto_rejected, agreed (car reserved), completed (car sold), cancelled. One open deal per buyer per car | business-workflows.md |
| Offer rules | The seller's minimum (percent or amount) and auto-reject settings. Offers must be at least 50% of asking | business-workflows.md |
| No money through Saaz | Saaz takes no payment. Contact details are shared once buyer and seller agree | Art direction (home trust section) |
| Audit log | Every change, append only for the website | data-model.md |
| Settings | Every number that is an assumption, admin-editable, logged | data-model.md |

## Build Assistant

| Term | Means | Source |
|---|---|---|
| Tag | `//name` in a comment, naming a page element (its `data-ref`) | Saaz_BuildAssistant |
| Element | A tagged part of a page; stable names map to `data-ref`, unstable ones to a path and label | Saaz_BuildAssistant |
| Task | One instruction in the queue (BA-0001...). Statuses are enforced by the database | Saaz_BuildAssistant |

## Testing

| Term | Means | Source |
|---|---|---|
| Test point (seam) | The public place a test watches behaviour: a database function called as a role, the API over HTTP, or the page in a browser. Agreed before tests are written | Saaz_EngineeringStandard, section 3 |
| Red first | A new test is seen failing on the old code before the change makes it pass | Saaz_EngineeringStandard, section 3 |
