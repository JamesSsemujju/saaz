# Saaz car stories: one story, on film and on the website

9 Nov 2026. For Saaz cars only (cars Saaz owns). Other sellers' cars don't get a story: the database refuses to save one, and the car page never shows one.

## What a buyer sees

- On the car page, under the photos: "Move over any part of the car to read about it." On a phone: "Tap any part of the car to read about it."
- Nothing is drawn on the car. No dots, no marks.
- Moving over a part (the grille, the headlights, the seats) lights it softly, dims the rest of the photo, and shows a dark caption beside it: the part, what the film says about it, and "Watch it in the film at 0:42".
- Above the details: the film's headline, a short introduction and "Watch the film on Instagram" (or YouTube, TikTok, Facebook).

## How the content team makes one

1. Film the car (the walkaround reels on @saaz_automotive).
2. Note the moments: for each part shown, write down the time and one or two lines of what the film says. These lines go on the website as they are, so the film and the website tell the same story.
3. Upload the car's photos as usual (Admin, Saaz cars).
4. Admin, Cars, the car, **Story for the website**:
   - Paste the film link (https, Instagram, YouTube, TikTok or Facebook).
   - Write a headline (up to 120 characters) and an introduction (up to 600).
   - Pick a photo. Drag across a part of the car to mark it. Write the part's name (up to 60 characters), what the film says (up to 400), and where it is in the film (minutes:seconds, for example 0:42).
   - Repeat for each part, on any photo. At most 40 points per car.
   - Save the story. Then "See it on the car page".

YouTube links open the film at that moment. Instagram, TikTok and Facebook can't be opened at a moment, so the link opens the film and the caption names the time.

## Rules the system keeps (Certain, tested)

- Only Saaz staff save a story; only for Saaz-owned cars.
- Buyers see a story only when the car is on sale, reserved or sold. A draft's story is seen by staff only.
- A mark must sit inside the photo, on one of the car's own photos. If a photo is removed later, its marks stop showing.
- Film links must be https to Instagram, YouTube, TikTok or Facebook.
- Everything written is shown as text, never as code.
- Marks are stored as a share of the photo, so they stay on the part on any screen, even where the page crops the photo to fit.

## Files

- `supabase/marketplace_32_car_stories.sql` (James runs it after reading)
- Car page: `src/scripts/app-public.js` (S.mountStory), `src/styles/cars.css` (.cs-*)
- Admin editor: `src/scripts/app-admin.js` (storyEditor), `src/styles/app.css` (.st-*)
- Tests: `tests/db_car_story_test.py`, `tests/browser_story_test.py`

## Design notes (from James's 9 Nov reference video)

Three planes: the photo at the back, the lit part in the middle, the caption on top, overlapping the photo. One signal: the only thing in the caption to tap is the film link. Big and small, nothing between: the part's name large, the rest small.
