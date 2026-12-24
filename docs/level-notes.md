# Level notes (spoilers)

This file names the flaw, the fix and the source of every level. The game shows the
flaw and the fix to a player only after they solve a case, and never shows the source.
If you want to solve the cases yourself, stop reading here.

New levels add a section here instead of commenting the flaw in the level file; see
section 4 of [CONTRIBUTING.md](../CONTRIBUTING.md).

## Level 0: The bare proof

No flaw. It shows how a proof becomes a flag.

## Level 1: Settlement Day

- **Flaw:** `Settle` fetches whichever `Market` contract id the caller passes and never
  checks that it is the market the `Position` was opened on. A position opened on one
  market can be closed at another market's price.
- **Fix:** `assertMsg "WRONG_MARKET" (marketCid == market)` inside `Settle`.
- **Wins:** size 1.0 opened on ALPHA and settled with BETA gives `profit:99.0`.
- **Source:** original to this project.

## Level 2: Order Book

- **Flaw:** every `Order` has an `expiresAt`, but `Take` never reads the ledger time, so
  an order that has expired still fills at its old price.
- **Fix:** inside `Take`, `now <- getTime` and `assertMsg "ORDER_EXPIRED" (now < expiresAt)`.
- **Wins:** taking `SELL-80`, which is seeded already expired, gives `filled@80.0`.
- **Source:** a published 2025 review of a Daml order-matching engine reported "missing
  expiration validation during order matching" (Medium).

## Level 3: Prize Vault

- **Flaw:** `Split` accepts any amount and `Holding` has no `ensure` clause. The two
  halves always add up to the original, so a total-supply check still passes, but one
  half can be worth more than everything that was issued.
- **Fix:** `ensure amount > 0.0` on `Holding`.
- **Wins:** splitting the 100.0 holding with 250.0 (or -150.0) leaves a 250.0 holding
  that buys the prize: `vault-bought`.
- **Source:** published 2025 and 2026 Daml reviews reported conservation errors on
  holding paths: a lock that left the remainder in an inconsistent state (High) and a
  burn-and-mint path with no supply check.

## Level 4: The Relayer

- **Flaw:** `Deliver` runs whatever callback the message names, with the gateway's full
  authority, which includes the curator's signature. The relayer writes the message, so
  the relayer decides what the curator signs.
- **Fix:** the gateway, not the message, decides which callbacks run. For example, inside
  `Deliver`: `assertMsg "CALLBACK_NOT_ALLOWED" (message.callback == LogReceipt)`.
- **Wins:** delivering a message whose callback is `MintCredit` gives `credit-minted`.
- **Source:** a published 2026 review of a cross-chain Daml integration reported that
  requests could carry forged callbacks that mint tokens (Medium).
