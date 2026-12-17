# Batch assign (built; this plan was written under the name "Bolt assign")

Built in the Games grid view: a referee panel on the right, pick a referee, then press Offer on the role you want on any game that day. The server (`GET /api/referees/:id/bolt` and `GET /api/bolt/referees`) decides which slots they can take; offers use the normal offer rule and are accepted one by one. Not built: a one-tap "whole column" offer, and the live "hide stretch" in the Assign sheet.

## Original plan

**Idea (from how Notch describes it):** next to each referee, a lightning-bolt button. In the grid view, press the bolt on a referee and then tap the slots they should take, and they are put on all of them in one step, instead of opening Assign for every slot.

## How it would work in Whistle
1. In the grid view each referee appears in a side list for the day (sorted by distance to the parks that day, with free / already-has-a-game cues).
2. The assignor taps a referee's bolt. That referee is now "armed".
3. Every slot in the grid that the referee could legally take stays bright; slots they cannot take (clash, availability, cannot arrive in time, rating does not suit) go grey with the reason on hover.
4. The assignor taps slots (or a whole column of games at one field) to add them. A counter shows "Ana Ruiz: 3 games".
5. Press Offer. All the picks go through the same server rules as a normal offer (`makeOffer`), and anything that fails is reported while the rest still goes through (this is how Suggest assignments already applies).

## Rules it must keep
- Same checks as today: no double-booking, availability, arrive-early and drive time, rating fit (shown, assignor can override a "stretch").
- Back-to-back: warn when the picked games leave a gap, or are at different parks; show "game 2 in a row".
- Offers still need the referee to accept (no change to the accept flow).

## Build steps
1. Grid view (done).
2. Referee side list in the grid (per day, distance sorted, free / busy cue).
3. Server: `POST /api/slots/check` (is referee X allowed on slots [..]?) for the live grey-out, and reuse `/api/assign/apply` to send the offers.
4. Armed-referee mode, click to add and remove slots, counter and Offer button.
5. Tests: only legal slots offered, other league unreachable, partial failures reported.

## Decisions
- **Role is picked per game** (decided by the owner). Tapping a game with an armed referee asks which role (Center, AR1 or AR2) from the roles still open on that game; roles the referee cannot take are greyed out with the reason.
- **Stretch referees** are shown too, but listed lower than good fits, and the assignor can filter them out (a "Hide stretch" toggle in the referee side list and in the role picker).
- **Accepting:** each game is offered and accepted one by one, as offers work today (no all-or-nothing bundles).
