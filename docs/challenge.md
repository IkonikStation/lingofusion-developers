# $1,000 Challenge

The header and Playground wallet open the same accessible challenge dialog.
Guests play server-validated practice games; sign in before starting for prize
eligibility. Entry is free and attempts are unlimited. A new attempt abandons the
previous active board. Signed-in scores and transcripts persist on the server;
guest identity is a random capability held in session storage.

## Rules and proof

For size `n`, the board is `n × n` and a win requires `n` consecutive marks in a
row, column, or either of the two full diagonals. There are `2n + 2` winning lines.
Both move orders are supported for every integer from 3 through 100.

* **3 and 4:** `generate-challenge-policy.cpp` computes exact ternary Minimax,
  without a depth cutoff. The shipped policy contains every AI position reachable
  against arbitrary human replies, for both move orders. The independent JS
  checker traverses every human reply: 511 reachable nonterminal states for 3×3
  and 57,241 for 4×4. No human victory is reachable. This verifies the deployed
  policy, rather than merely relying on a general theorem about the game.
* **5 through 100:** a bipartite matching supplies two disjoint private cells per
  winning line on the 5×5 and 6×6 bases. To extend from `n` to `n+2`, embed the
  base in the middle, preserving both diagonals, and add four disjoint pairs for
  the new outer rows and columns. The executable certificate checks bounds,
  disjointness and coverage of every winning line on each individual board size.
  After every human move in a pair, the AI occupies its free partner. If that
  partner is already occupied by the AI, or the human selects an unpaired cell,
  the AI may take any empty cell. Thus a human can never hold both cells of any
  private pair, and cannot fill any winning line. An extra opening AI move can
  only strengthen this invariant, proving both move orders.

Pairing strategy background: József Beck, *Combinatorial Games: Tic-Tac-Toe
Theory*, Theorem 3.3, [chapter excerpt](https://www.cs.umd.edu/users/gasarch/COURSES/752/S26/BOOKS/Combgamesttt.pdf#page=65).
The pair construction in this repository is generated and checked locally.

`npm run build` refuses to build unless all 98 sizes pass certification.
`npm run test:challenge` adds an independent winner detector, every possible entry
to every defensive pair, actual play in both orders, and API tampering,
concurrency, replay, scoreboard and claim checks. Runtime certification fails
closed before a game starts. The AI is guaranteed not to lose; a normal legal
playthrough therefore cannot earn a victory. This fact is disclosed in the UI.

Regenerate the policy with:

```sh
clang++ -O3 -std=c++17 scripts/generate-challenge-policy.cpp -o /tmp/challenge-policy
/tmp/challenge-policy shared/challengePolicy.mjs
npm run test:challenge
```

## Server authority and rewards

`/api/challenge` always uses the Cloudflare gateway, including on GitHub Pages.
It never uses the browser's simulated API or balances. The existing BillingLedger
Durable Object serializes game state, revisions and scoreboard updates. The
browser supplies only a cell and revision. The server chooses every AI move,
checks occupied cells and game termination, and binds ownership to a verified
session or a separate guest capability. Transcripts contain cell indices in move
order; first player and rules version are retained with the game.

GET returns selected-size certification, active game and scoreboard. POST accepts
`action: start` with `size, first`, `action: move` with `gameId, cell, revision`, or
`action: claim` with `gameId, recordingUrl, unedited, screenCapture, facecam,
handcam`. Identity, eligibility, amount and results are never accepted from the
client. A missing or failed proof blocks play and eligibility. Network failures
recover the saved position rather than resending a move blindly.

A claim requires a prize-eligible server victory, an exact transcript replay and
an HTTPS link to the unedited recording. All three required views must be
attested. Recording links are stored, never fetched by the gateway. Recording
review is manual: the server cannot establish facecam/handcam authenticity from
a checkbox. No automatic balance change occurs when a claim is submitted.

The configured wallet owner (`UNLIMITED_OWNER_EMAIL_SHA256`) is the default
reviewer. Set `CHALLENGE_REVIEWER_EMAIL_SHA256` to the SHA-256 of a different
reviewer's lowercase email to override this. Reviewer access requires an actual
signed-in session; an API key is insufficient. An absent reviewer configuration
fails closed. Using the reviewer's session Bearer token:

* GET `/api/challenge/review` lists pending claims and recording links.
* POST `/api/challenge/review` accepts `gameId`, boolean `approve`, and a required
  `note`. Approval also requires `recordingVerified: true`, after reviewing the
  complete recording and all three views.

Approval independently replays the stored victory again. The fixed $1,000 API
credit, approval record and unique game receipt commit in one billing transaction.
Retries return the existing receipt and cannot grant additional credits.
Rejections and unsuccessful games grant no credit. There is no client-callable
balance-increase operation. Changes to the game rules require a new version and
fresh verification; old unverified games cannot claim rewards.
