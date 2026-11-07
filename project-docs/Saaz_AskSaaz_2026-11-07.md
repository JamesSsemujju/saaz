# Ask Saaz: the car search you talk to (7 Nov 2026, BA-0020)

James: AI is the interpreter. It reads what the buyer wants, the database finds the cars, and when nothing matches it suggests what is like it.

## How a buyer uses it
- Buy cars has one line at the top: "Describe the car you want" and Ask. The home page quick search has "Describe it to Ask Saaz", which opens it.
- They write in their own words, English or Luganda, or speak it with the phone keyboard's microphone.
- The answer: one or two sentences, what Saaz understood (SUV · UNDER UGX 60M), and the cars. Follow-ups refine it: "cheaper", "only automatic", "what about Subaru".
- Nothing matches exactly: "Nothing on Saaz matches exactly. 3 similar cars:" and the similar cars.
- Still not right: "Ask Saaz to import it" (signed in; it sends what they asked and their mobile). Admins are told; Admin, Customers and deals, Import requests lists them with a status (New, Called, Closed).
- The filters and the full list stay below, as before.

## How it works
1. The page sends the message, the last few turns and the last filters to the Edge Function `ask-saaz`.
2. The function checks the caps (`ai_allow`: per network address per hour, everyone per day), reads what is on sale (`search_catalog`, kept for a minute) and asks a Claude model once.
3. The model must call one tool, `show_cars`, with: a short reply, the tags, the exact filters and looser "similar" filters. It never lists cars itself.
4. The function cleans the filters (known keys and types only) and the database searches (`search_cars`). Nothing exact: the similar filters run.
5. Every car shown exists and is on sale. The model can't invent one.

Model: `claude-haiku-5-5`, Anthropic's fastest (Certain, Anthropic's model page on 7 Nov 2026), lowest effort, one call per question. Change it with the secret `SAAZ_AI_MODEL`.

## Speed
- Saaz's own part (caps, catalogue, search, page): about 130 ms from Ask to the answer on screen, measured locally with a model stand-in that answers at once.
- The model adds its own time per question. Not measured: no key here. Likely about a second for the fastest model; test it once the key is set.

## Cost and limits
- One model call per question. With today's catalogue, about 1,500 words in and 150 out: roughly UGX 1 per question at Anthropic's listed starting price (Guess; check the bill after the first week).
- Caps (Admin, Settings): `ai_per_hour` 30 per person, `ai_per_day` 3,000 for everyone. `ai_search` switches it off. Network addresses are not stored, only a daily hash.
- What buyers type goes to Anthropic to be read. The privacy page should say so before launch (not done).

## To switch it on
1. Run `supabase/marketplace_28_ask_saaz.sql` in the SQL Editor.
2. Supabase, Edge Functions, Secrets: add `ANTHROPIC_API_KEY` (Anthropic console). Never paste it in chat.
3. Deploy the function `ask-saaz` (supabase/functions/ask-saaz/index.ts).
4. Ship the zip. Without the key the box says Ask Saaz isn't switched on yet; nothing breaks.
