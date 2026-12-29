# Card Binder

A phone-friendly Pokémon card collection tracker with its own card database.
There are no logins. Each person's cards are saved only on their own phone. The only time any of it is sent is when they use Claude: the card being researched, a trade they ask it to rate, or a deck and up to 60 other cards when they ask for deck advice.

## Try it on this PC
`npm run dev`, then open http://localhost:8787

## Put it online (GitHub Pages)
The app is the `docs` folder. In the repository's Settings, Pages, publish the `main` branch from `/docs`.

Then install it on each phone or tablet:
- **Android:** open the address in Chrome and tap Install. It appears with the other apps.
- **iPhone or iPad:** open it in Safari, tap Share, then Add to Home Screen. Open it from that icon **before** adding cards, because the app and Safari save separately.

It opens without a connection too, but prices need the internet.

## Your existing cards
`my-cards.json` holds the collection and prices from the earlier tracker. Send it to your phone, then choose it under More, Load a file.
It is not part of the website, so other people do not see it.

## Research by Claude
Under More, paste a key from the Claude Console. Claude then finds the most recent PSA 10 sale of a card, and PriceCharting's own PSA 10 price. Rare cards are looked up as they are entered (this can be turned off). Any other card has a button on its page.
The newest sale is the value. A sale over a year old gives way to PriceCharting's price, and one far from that price is held for checking. A sale counts only if it is dated, comes from PriceCharting, PSA, Card Ladder, eBay or TCGplayer, and Claude was really shown that page. To save money the card's PriceCharting page is read first, and the web is searched only if that does not settle it.
Each person uses their own key. Never put a key in these files. Use one made just for this app, in its own workspace with a low spending limit.
`docs/anthropic.js` is Anthropic's official JavaScript library, bundled with esbuild (Apache-2.0 licence).

## Trade checker
Add the cards on each side. It compares ungraded prices, rarity, set completion and the effect on saved decks. If a card has no price it says so instead of guessing.
"We traded" updates the binder in one step, with an Undo.

Either side can be any card, owned or not. Turn on "Trade feedback from Claude" to have Claude rate a trade from Poor to Great. It sees only the facts on the screen, and any point quoting a dollar amount that is not among them is dropped.

## Decks
**Deck focus:** pick any primary types, attack speed (by Energy cost), damage level and damage target. The app finds legal Pokémon with one attack that meets every choice, and Claude's advice follows it too. Attack facts are read from the printed text by `scripts/attacks.mjs`; a few oddly worded older cards are read as Active only.
**Basic Energy:** recommended total is 6 plus 3 for each Energy the main attacks cost on average, less Special Energy. That gives 12 for two-Energy attacks and 15 for three, in line with common guides. Types follow the attack costs. Nothing can take a deck above 60.

Checks 60 cards, the four-copy limit, Basic Pokémon, ACE SPEC and Radiant limits, evolution lines and Standard or Expanded legality (from TCGdex, as of the last catalogue update).
**Trainers:** Items, Supporters, Stadiums and Tools are matched to the deck from their printed text (`docs/trainers.js`), owned or not. Cards that depend on something the deck lacks, or that the card database cannot confirm (such as Tera or Ancient), are left out.
**Editing:** tap Edit in the binder, or on a card, to change its copies, version or the card itself, or to remove it. Every change can be undone.
**Variants:** each version of a card has a short note on how to recognise it (`explain` in `docs/variants.js`). Foil patterns that could not be confirmed are named, not described.
**Pictures:** a version with its own TCGplayer picture shows that picture. Otherwise the card's regular picture is shown, any shine is drawn on, and the app says so. Pictures load from TCGdex, pokemontcg.io and TCGplayer.
**Search:** every typed word must fit the card's name, number, set, set code, rarity or version. Misspelt words are corrected, and if nothing fits, the closest cards are shown and labelled as such.
**The right PriceCharting page:** a page confirmed once is remembered on the device and read first next time. A person can also paste the right page on a card.
**PSA 10 prices:** the app checks that a PriceCharting page is for that card and version (`pageFits` in `docs/pricing.js`), and that the figure is on the page when its text is available. Prices with a PSA 10 sale behind them count towards totals. Others are labelled estimates and kept apart.
**Updating many values:** Binder > Update values refreshes every ungraded price for free, or has Claude look up PSA 10 prices for the rare cards that need one (Common, Uncommon and cards with no listed rarity are left out). It shows a rough cost first and can be stopped.
**While Claude works:** a clock shows the time and the step Claude's reply has reached (`docs/progress.js`), and says so if nothing has arrived for a minute.
**Loading a spreadsheet:** `docs/sheet.js` reads .xlsx and CSV files on the device. It finds the name, number, set, version, quantity and owned columns itself, leaves out cards marked as not owned, and shows everything for checking before it is added. Rows that do not clearly match one card are never guessed.
**Chase list:** wanted cards with their price and the deck they are for. Add missing cards, suggested Trainers, or Claude's picks from cards not owned.

Claude can suggest swaps from cards already owned. The app drops any suggestion whose quoted card text is not really on the card, or that would break a deck rule. The advice itself is still an opinion.

## Backups
More, Save a backup makes a file with every card, deck and price. Clearing the browser's data or losing the phone erases the binder, so keep a recent one.
To move to a new phone, load the backup there.

## Prices
Each price keeps its source and date, and the last 20 are kept as history.
- Ungraded: TCGplayer's market price, checked once a day. You can also enter one by hand.
- PSA 10: tap "PriceCharting" on a card to look it up, then "Add price".
- A price that looks wrong (PSA 10 below ungraded, or far from the last one) is questioned before it is saved.
- Every PSA 10 price says what it is based on. Estimates with no sales seen are shown but not counted in totals.

## Update the card database
`npm run catalog` downloads the newest sets from TCGdex (about 20 seconds), then commit and push.
It also looks up TCGplayer product numbers for new cards (kept in `data/products.json`; a first full run takes several minutes) and fills missing pictures from the open pokemon-tcg-data list, only where set, number and name agree.
Cards missing from TCGdex go in `scripts/extra-cards.json`.

`npm test` runs the checks.
