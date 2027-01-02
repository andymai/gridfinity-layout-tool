# API

Vercel serverless endpoints for cloud sharing, collaborative editing auth, and ML telemetry.

```mermaid
graph TB
    Client[Client Browser]

    subgraph "Endpoints"
        POST_S["POST /api/share"]
        GET_S["GET /api/share/[id]"]
        PUT_S["PUT /api/share/[id]"]
        DEL_S["DELETE /api/share/[id]"]
        AUTH["POST /api/liveblocks-auth"]
        ML["POST /api/ml-telemetry"]
    end

    subgraph "Validation (lib/)"
        RL[rateLimit.ts] --- VAL[validation.ts]
        VAL --- DVAL[designerValidation.ts]
        CF[contentFilter.ts] --- SH[shared.ts]
    end

    subgraph "Storage"
        BLOB[(Vercel Blob)]
        REDIS[(Redis KV)]
    end

    Client --> POST_S & GET_S & PUT_S & DEL_S & AUTH & ML
    POST_S & PUT_S --> VAL & CF
    POST_S --> DVAL
    RL --> REDIS
    POST_S & GET_S & PUT_S & DEL_S --> BLOB
    ML --> REDIS
    AUTH -->|Liveblocks SDK| BLOB
```

## Endpoints

| Endpoint                        | Method         | Rate Limit | Purpose                                                          |
| ------------------------------- | -------------- | ---------- | ---------------------------------------------------------------- |
| `/api/share`                    | POST           | 100/min    | Create layout or designer share                                  |
| `/api/share/[id]`               | GET            | 100/min    | Fetch share with metadata                                        |
| `/api/share/[id]`               | PUT            | 100/min    | Update share (requires delete token)                             |
| `/api/share/[id]`               | DELETE         | 100/min    | Delete share (requires delete token)                             |
| `/api/liveblocks-auth`          | POST           | 100/min    | Collaborative editing session auth                               |
| `/api/ml-telemetry`             | POST           | 100/min    | Aggregated ML training data                                      |
| `/api/docs-ask`                 | GET            | none       | Ask AI status: `{ enabled, resting, limited, backAt }`           |
| `/api/docs-ask`                 | POST           | 20/hour    | `{ op: 'ask' }` streams an answer as server-sent events          |
| `/api/docs-ask`                 | POST           | 20/hour    | `{ op: 'compact' }` condenses a chat into a signed summary       |
| `/api/docs-ask`                 | POST           | 60/hour    | `{ op: 'feedback' }` sends a thumb, or its reason and note       |
| `/api/docs-ask`                 | POST           | 60/hour    | `{ op: 'report' }` sends a report that the reader approved       |
| `/api/docs-ask`                 | POST           | 30/hour    | `{ op: 'title' }` names a chat from its first signed turn        |
| `/api/docs-ask`                 | POST           | none       | `{ op: 'resume' }` goes on with a turn after a browser tool      |
| `/api/photo-trace`              | GET            | none       | AI trace status: `{ enabled }`                                   |
| `/api/photo-trace`              | POST           | 30/hour    | Outlines the tools in one photo with a model                     |
| `/api/mcp`                      | POST           | 600/hour   | Public MCP server: compute tools for outside agents              |
| `/api/mcp/account`              | POST           | 300/hour   | The MCP server for a call with an account token                  |
| `/api/oauth/metadata`           | GET            | none       | OAuth discovery documents for assistants                         |
| `/api/oauth/token`              | POST           | 600/hour   | OAuth tokens for assistants                                      |
| `/api/oauth/authorize`          | GET            | 30/10 min  | Checks an assistant's request, then opens the consent page       |
| `/api/oauth/consent`            | GET, POST      | 60/10 min  | The signed-in maker reads and answers a pending request          |
| `/api/oauth/grants`             | GET, DELETE    | 60/10 min  | The signed-in maker lists and ends an assistant's access         |
| `/api/oauth/proposals`          | GET, POST      | 120/10 min | The signed-in maker lists and decides an assistant's proposals   |
| `/api/oauth/versions`           | GET, POST      | 60/10 min  | The signed-in maker lists and restores kept versions             |
| `/api/auth/login/[provider]`    | GET            | 30/min     | Begin OAuth flow (Google / GitHub)                               |
| `/api/auth/callback/[provider]` | GET            | 30/min     | OAuth code exchange + session mint                               |
| `/api/auth/logout`              | POST           | 100/min    | Clear session cookie + KV row                                    |
| `/api/auth/me`                  | GET            | 100/min    | Return signed-in user profile                                    |
| `/api/sync/layouts/[id]`        | GET/PUT/DELETE | 60–240/min | Per-user layout sync (LWW + tombstone)                           |
| `/api/sync/designs/[id]`        | GET/PUT/DELETE | 60–240/min | Per-user Bin Designer design sync                                |
| `/api/sync/manifest`            | GET            | 240/min    | Per-user index + If-Modified-Since 304                           |
| `/api/sync/export`              | GET            | 240/min    | ZIP of all live items + manifest                                 |
| `/api/sync/account`             | DELETE         | 60/min     | Cascade-delete account + KV + blobs                              |
| `/api/meshes/[hash]`            | PUT            | 60/min     | Store an imported mesh file once by its SHA-256                  |
| `/api/meshes/[hash]`            | HEAD           | 240/min    | Whether this account holds a mesh file, with its Blob URL        |
| `/api/kofi-webhook`             | POST           | 60/min     | Ko-fi payment ingest → supporters                                |
| `/api/supporters`               | GET            | 120/min    | Public supporter list for /supporters                            |
| `/api/credits`                  | GET            | 120/min    | Passes on sale with their prices (`AI_ECONOMY=v2` only)          |
| `/api/credits`                  | POST           | 20/hour    | Start a Stripe payment for credits or a pass                     |
| `/api/stripe-webhook`           | POST           | 120/min    | Signed Stripe events → Ask AI credits and passes                 |
| `/api/missing-asset`            | GET, HEAD      | none       | A 404 with `no-store` for a hashed file that is not there        |
| `/api/supporters/me`            | GET            | 120/min    | The caller's own supporter status (200 for anonymous)            |
| `/api/supporters/me`            | PATCH          | 20/hour    | Rewrite the caller's own name/message/anonymity + badge          |
| `/api/community`                | POST           | 10/day     | Publish a design to the community showcase                       |
| `/api/community`                | GET            | 240/min    | Browse/paginate the community showcase index                     |
| `/api/community?capabilities=1` | GET            | none       | Report the publish/prints/description server switches            |
| `/api/community?describe=1`     | POST           | 20/hour    | Draft a design's description with Claude Haiku                   |
| `/api/community/[id]`           | GET            | 240/min    | Fetch a single community design's detail                         |
| `/api/community/[id]`           | PUT            | 60/day     | Update a published design (owner only)                           |
| `/api/community/[id]`           | DELETE         | 60/day     | Unpublish a design (owner, or admin via `COMMUNITY_ADMIN_TOKEN`) |
| `/api/community/prints`         | GET            | 240/min    | List a design's print reports plus the derived summary           |
| `/api/community/prints`         | PUT            | 10/day     | Create or replace the caller's own print report                  |
| `/api/community/prints`         | DELETE         | 60/day     | Delete the caller's own print report                             |
| `/api/community/prints`         | POST           | 10/hour    | `{ action: 'report' }` flag someone else's print report          |
| `/api/bin-files/[id]`           | GET            | 30/hour    | A bin's print file, made once, as a 302 to its blob              |

`?describe=1` (`_lib/communityDescribe.ts`) is off (503) unless `COMMUNITY_DESCRIBE_ENABLED=true` and `ANTHROPIC_API_KEY` is set; `capabilities` reports it as `describeEnabled`. It needs no session, refuses another origin, and adds each call's cost to `communityDescribe:spend:{day}`; at `COMMUNITY_DESCRIBE_DAILY_CAP_USD` (default 2) it answers 429 `RESTING` until the next UTC day. A draft that fails the description low-effort check answers 502, and the client keeps its template.

See [`auth/README.md`](./auth/README.md) for the OAuth setup and [`sync/README.md`](./sync/README.md) for sync semantics, quotas, and the LWW + tombstone state machine.

## Mesh store

Each imported mesh is one Blob file at `meshes/{hash}`, the SHA-256 of its bytes (layout in `src/shared/generation/meshFile.ts`, mirrored by `_lib/meshFile.ts`). Public and write-once: the URL needs the hash, and the hash needs the content. Clients read it from the CDN. `users:{uid}:meshes` holds an account's hashes and sizes, with totals in `users:{uid}:meshUsage` checked against `MESH_QUOTA_BYTES` and `MESH_QUOTA_COUNT` in the same Lua step that records a hold; `mesh:holders:{hash}` is the refcount set. Off unless `MESH_STORE_ENABLED=true`, which also gates synced designs naming files by hash (`sync/README.md`).

## Ask AI (`docs-ask.ts`, `_lib/docsAsk/`)

The docs assistant on `/docs`, on `claude-sonnet-5-6`, with the corpus that `scripts/build-docs-llms.ts` writes to `dist/docs/ask/`: a page map in the system prompt, and the `read_page`, `search_docs`, `drawer_fit`, `plan_layout`, `split_plan`, `bin_size_for`, `print_estimate` and `printer_bed` tools. The client keeps the history, and each request rebuilds it to the same bytes, so the prompt cache and the thinking blocks stay valid. `drawer_fit` and `plan_layout` run the app's own code through `_lib/agent`, a bundle that `scripts/build-agent-server.ts` builds. A browser tool (`CLIENT_TOOLS`: `list_my_layouts`, `read_my_layout`, `read_my_settings`) reads the reader's own data once they allow it. It ends the request with a signed `pending` envelope, and `resume` goes on once the reader's browser answers. Each envelope runs once (`docsAsk:resume:{nonce}`), so production refuses `resume` without Redis.

Off unless `DOCS_ASSISTANT_ENABLED=true` and `ANTHROPIC_API_KEY` is set. Each answer adds its cost to `docsAsk:spend:{day}` and to `askAi:spend:{month}`, which both doors share. A model call that fails without its final usage adds at least its estimate: its input and every output token that it may write. A reader who leaves ends the model call (`supportsCancellation` in `vercel.json`). That call adds its input and the output until then (`stoppedCostUsd`), and `waitUntil` keeps the function until the charge, the credits and the trace are done. At `DOCS_ASSISTANT_DAILY_CAP_USD` (default 5) the endpoint answers 429 `RESTING` until the next UTC day. Both doors also rest when their spend for the day reaches its share of `ASK_AI_MONTHLY_BUDGET_USD` (default 300 for each UTC month, `_lib/docsAsk/pace.ts`). The share is twice the money left at the start of the day, divided by the days left, and never more than the money left. The share does not stop an account in `APP_ASSISTANT_STAFF`, but its spend counts, and the door's cap stops it. In production, only with the reader's analytics switch on, it sends PostHog `$ai_*` traces with the question, answer, tool inputs and server tool results. A question is one trace and a chat is one session: a request that waits for the browser sends a `browser-wait` span, and the last request sends the `$ai_trace` event with the question's totals, notice code and `docs_ask_size_limit`. Opted-in questions refused for budget, day limit, credits or length can send `ask_ai_refused` without IDs. Follow-ups need `TOKEN_SALT` to sign turns. `DOCS_ASK_CORPUS_DIR` points a local run, such as `pnpm run docs:ask-eval`, at another docs build.

`door: 'app'` is the panel in the app. That door lists `propose_changes` (`CLIENT_TOOLS`); the docs door lists it only while the app door is on for everyone, as a `#changes=` link. The app door signs with its own keys, counts `app.ask` (60/hour) and `appAsk:spend:{day}` against `APP_ASSISTANT_DAILY_CAP_USD` (default 20), and is off unless `APP_ASSISTANT_ENABLED=true`, or `staff` for the user ids in `APP_ASSISTANT_STAFF` (comma-separated; their traces set `docs_ask_staff`). `GET ?door=app` reports its state. An ask can carry one `read` of the open work (`_lib/docsAsk/sentRead.ts`). `done` carries a compact copy of the turn: large browser data trimmed by each tool's `compact` rule, images as notes, and page reads trimmed on rebuild (`api/_lib/docsAsk/compact.ts`).

`ASK_AI_QUICK_SHARE` (0 to 100) turns on the Quick level of the app door, on Haiku (`_lib/docsAsk/levels.ts`). It is the percent of new chats starting there, and `GET ?door=app` reports it in `quick`, with the asker's free questions `left` on each level (`network`: the address of an account ran out, not the account). `start` repeats `left` after an ask, and a question that goes back does so before the last event. Unset, a `level` in a request does nothing. An ask runs on its `level` (`quick`, or `standard` for Medium), or on the other one when that one is used up. Quick counts `appAsk:quickSpend:{day}` against `APP_ASSISTANT_QUICK_DAILY_CAP_USD` (default 5) and `APP_ASSISTANT_QUICK_DAILY_QUESTIONS` (default 50), and the doors leave it some of the month, at most 1% of the budget for each day left. Medium takes the turn over, and keeps it, when the app refuses a change of Quick (not after an app error), when Quick proposes a cutout change, and when its model declines or fails with nothing left on screen. A `redo` event takes back the dropped round, or a short text after applied changes whose stream broke. An ask with `stepUp: true` is the reader's own request for Medium, and Quick never takes it over. All step ups but one after a failure have one count for each person, with the limit of Medium. One that Medium has no money for is given back. The `pending` envelope signs the level.

`ANTHROPIC_SPARE_API_KEY` is the key of a second Anthropic account (`_lib/docsAsk/spare.ts`). It pays first for each free call of both doors: a question, also the free one on Deep, a summary and a title. Then the door's own money pays, and Quick answers for Medium only when both are used up. Its spend counts in `askAi:spare:{day}` against `ASK_AI_SPARE_DAILY_CAP_USD` (default 10). It is not part of a door's cap or of the month's budget, so a day can cost these caps together. When the account has no credit or refuses the key, `askAi:spareOut` rests it for an hour. Questions that credits pay for never use it. The API drops the thinking that the other account wrote, without an error. Its calls have `docs_ask_spare` in their trace.

Only the app door limits one asker's day: past `APP_ASSISTANT_DAILY_QUESTIONS` (default 15) it answers 429 `DAILY_LIMIT` (`_lib/docsAsk/dayLimits.ts`). An ask carries at most 59 turns, so its reply leaves at most 60 for the compact op. Each turn's signature (`v: 2`) covers the one before it, and the first covers the session id. The server uses only the part before the first link that fails, or that has an unknown `v`. It counts the rest in `start`'s `dropped`, and the next turn starts a new chain. A repeated signature fails the request. Each turn records `tokens`, what its last round read and wrote, and a `pending` envelope signs the same running total. Before a call, the server adds the question to the larger of that count and its own estimate of the history, and answers 413 past `SIZE_BUDGET_TOKENS`. When a later round would pass it, one last round answers without tools, with up to `LAST_ROUND_EXTRA_TOKENS` more. Past that, or with no text, the turn ends unsigned, with a notice. The 512 KiB body cap is the second limit (`api/_lib/docsAsk/size.ts`). An app ask or resume can also carry one JPEG photo, 3 MB in all (`overBodyCap`); the turn and its `pending` envelope sign only its hash and size, and each resume must send the same image again. `done` sends `size: { used, budget, bodyLimit }`.

Past 90%, or at 40 turns, the panel sends `op: 'compact'`: Sonnet 5.6 summarizes all but the last 4 turns into one signed summary turn, and the server signs the kept turns again as a new chain from it. It keeps fewer turns when those alone would fill half of either limit, and none as a last resort, so a full chat of a few huge turns still condenses. No size gate applies to it. It takes a body up to 2 MiB and counts against `docs.compact` or `app.compact` and the door's cap. Its summary call runs on when the reader leaves, for at most 100 seconds, so that its true usage counts. A carry adds `from: { door, sessionId }`, and condenses all of that chat into a summary for the new `sessionId`. A chat that lost a turn condenses whole too, so no kept turn goes out of line with the panel's.

`op: 'title'` names a chat (`_lib/docsAsk/title.ts`): Haiku 5.5 reads the chat's first turn, which the server verifies, and writes one line. Each first turn gets one call in 30 days (`docsAsk:title:{signature}`), then 409 `TITLED`. The call counts against `docs.title` or `app.title` and the door's cap.

## Ask AI credits (`credits.ts`, `stripe-webhook.ts`, `_lib/credits/`)

A signed-in maker buys one pack of `PACK_CREDITS` on Stripe's hosted checkout page, with Managed Payments: Stripe is the seller, and handles taxes, receipts and disputes. The sale is closed unless `ASK_AI_CREDITS_ENABLED=true`, or `staff` for the ids in `APP_ASSISTANT_STAFF`, and it needs `STRIPE_SECRET_KEY`, `STRIPE_CREDITS_PRICE_ID` and `STRIPE_WEBHOOK_SECRET`. The Stripe price has the amount, and the session's metadata has the number of credits, because Stripe can charge in the buyer's own currency.

Only the webhook adds credits, never the page that a buyer returns to. It works while the sale is closed too. In Stripe, send it `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded`. Bot Protection challenges Stripe's servers, so the path needs a firewall bypass rule. The signature covers the body's exact bytes, so a web handler reads the raw text.

In Ask AI, a question on Medium uses 1 credit once the free ones of the day are gone, and Deep (`DEEP_MODEL`) always uses 2 (`_lib/docsAsk/paid.ts`). The panel shows the price and sends it as `credits`: without that agreement no question uses any, and a Deep question answers 402 `NO_CREDITS`. The credits are on hold while the model works. They go back when the server fails, when the daily cap ends the turn, or when Quick answers in the end. They also go back when the reader stops before the first word or the model declines, but only 3 times a day for each account. A turn that waits for the browser used them already, and its signed envelope names the hold, the credits and the payer (`paid`). From then on only a failure of the server gives them back, one time, and only to that payer. A thumbs down also gives them back, for a day and `CREDITS_BACK_A_MONTH` times a month. The first Deep question of an account is free while credits are on sale. It travels as `paid` with 0 credits, on the free money, at most 10 a day for all accounts and 3 for one address (`askAi:deepTrials:{day}`). The status names it as `trial`. The other questions with `paid` have their own money, `askAi:paid:{day}` up to `ASK_AI_PAID_DAILY_CAP_USD` (default 20), outside the month's budget. An account with credits can also condense its chat from it, 5 times a day.

`users:{uid}:credits` holds the balance and one `hold:{id}` for each question that runs, with no TTL (`_lib/credits/ledger.ts`). A hold that nobody settles goes back after `HOLD_MS`. The hold of a turn that waits is marked `used`, so nothing goes back when it ends. An answer keeps its credits as `answer:{id}` for `ANSWER_MS`, and `{id}` is its trace ID. `trial` names the question that took the free one on Deep, and `used` when it is over. `credits:payment:{id}` holds what a payment bought and what part was refunded. Each event writes its fact there, and one script moves the balance to match, so a repeated event or a refund that arrives before its payment ends at the same balance. A refund takes back its share, down to zero, also from holds and answers. `DELETE /api/sync/account` deletes the balance and empties `user` in each payment record. A payment for an account that is gone adds nothing, and the log asks for its refund.

`AI_ECONOMY=v2` (`_lib/credits/economy.ts`) ends the sale of credits, and with it the free question on Deep. Credits that are left pay as before. In their place it sells the passes `pass7`, `pass30` and `pass90`, named by their days. Each is on sale only with its Stripe price (`STRIPE_PASS_7_PRICE_ID`, `STRIPE_PASS_30_PRICE_ID`, `STRIPE_PASS_90_PRICE_ID`). `POST /api/credits` then needs the `product`. `GET /api/credits` gives the `products` on sale with their Stripe prices, so the key needs to read prices, `start` and `aDay` (about what a pass pays for, at once and each day), and `supporter`, which the app reads again while a buyer pays. Each status has `supporterOnSale`: whether this asker can buy a pass.

A pass is `passUntil` in `users:{uid}:credits`. A payment adds its days once, after the ones that still run, and a refund takes its share back, never to before now. With it comes an allowance of model cost in micro-dollars (`ALLOWANCE`): each payment fills it to its start, and it refills each day while the pass runs. `supporterOf` reads both and `spendAllowance` takes the cost of a call. The refill never stops, so `takeAllowance` takes the usual cost of a call first (`USE_MICRO_USD`), or refuses it, and the charges settle that (`_lib/docsAsk/allowance.ts`). These calls also count against `ASK_AI_PAID_DAILY_CAP_USD`.

When a payment first adds days, the webhook emails the buyer through PostHog (`_lib/credits/passEmail.ts`, in the shared look of `_lib/email/layout.ts`), after it answers Stripe. It needs `VITE_PUBLIC_POSTHOG_KEY`, and `POSTHOG_PROJECT_SECRET_API_KEY` with the scope `transactional_email:write`. A send that fails is logged, and the days stay. Only an address that the provider verified gets one.

`pnpm supporter-admin grant <account id> --key=<name>` with `--days=<n>` or `--allowance=<dollars>` gives either by hand through the same calls, once for each key, and prints what it did. `--kofi=<transaction id>` replaces the key with the id of that payment's reward. `--dry-run` writes nothing.

`pnpm supporter-admin link <account id> --kofi=<transaction id>` is for a supporter who pays Ko-fi in US dollars from an address that their account does not have (`_lib/credits/handLink.ts`). The transaction finds the address by the reward that waits under its hash, so nobody types an address. What waits under it lands at once, and later payments when they come. It adds nothing for a payment that `grant --kofi` gave. The link is apart from the profile, which each sign-in writes anew, and it wins over a sign-in with the same address. An address that another account has is refused. `unlink` or the deletion of the account ends it. The wall and the badge stay as they are.

In Ask AI, `v2` gives 5 free questions a day on Standard, unless `APP_ASSISTANT_DAILY_QUESTIONS` is set. Deep answers 402 `SUPPORTERS_ONLY` to a maker with no pass and too few credits. A Supporter uses the free questions first, and then the allowance pays for Standard. Deep is never free. When the allowance holds too little for it, the question goes on a level lower, and its `level` has `lowered`, with the time when the refill covers Deep. The `pending` envelope (`paid.allowance`) and the photo ticket (`by`) name who pays, and no other account can go on with that turn. Each resume and ticket trace is a model call and takes its own hold. One that the allowance does not cover answers 429 `ALLOWANCE_USED` with `backAt`. The status, `done` and each 402 or 429 of an ask or a summary have `supporter`, and `backAt` is earlier than the new day when the refill covers a question on Standard first.

## MCP server (`mcp.ts`, `_lib/mcp/`)

A public MCP server on stateless Streamable HTTP with the official SDK. It speaks protocol 2026-07-28 and answers 2025-era clients. It lists the compute tools from `_lib/agent`: `drawer_fit`, `plan_layout`, `plan_drawers`, `check_layout`, `split_plan`, `baseplate_setup`, `bin_size_for`, `print_estimate`, `design_bin` and `design_bins`. It also lists `docs_search` and `docs_read` (`_lib/mcp/docs.ts`), prompts (`_lib/mcp/prompts.ts`) and the Agent Skill as `skill://` resources (`_lib/mcp/skills.ts`). The compute tools keep nothing, and each tool with a link but `drawer_fit` also returns it as a `resource_link` part. For a plan or a layout file with a bin, `plan_layout` and `check_layout` return the drawer map as a PNG too, and `design_bin` returns a drawing of the bin from its settings: `api/_lib/mcp/planImage.ts` draws them with `@resvg/resvg-js` and the font that `includeFiles` ships. For a host with MCP Apps, `plan_layout` and `design_bin` each name a view (`api/_lib/mcp/planApp.ts`, `api/_lib/mcp/binApp.ts`) that draws the same picture from the `_meta` of the result, on the shared page of `api/_lib/mcp/appView.ts`. Each request gets its own server and transport, and carries one JSON-RPC message, so the limits below count tool calls. `vercel.json` gives `/api/mcp` open CORS headers, and a firewall rule lets it past Bot Protection.

Off unless `MCP_SERVER_ENABLED=true`. Hosted clients share IP addresses, so the `mcp.call` limit per IP is loose. `mcp:calls:{day}` counts every request against `MCP_DAILY_CALL_CAP`, and production refuses when Redis is missing or fails. Until `TOOL_CALL_EVENT_CEILING` tool calls and `OTHER_EVENT_CEILING` other requests in a day (a notification or `ping` counts against neither), `_lib/mcp/analytics.ts` sends the `@posthog/mcp` events, without tool arguments, results or error text, and with `mcp_access` (`account` or `public`). A failed call carries one fixed reason code from `toolFailure` in `$mcp_error_type`, and no error text. Its answer to a 2025-era `initialize` carries an `Mcp-Session-Id` (`sessionTokenFor`), so the client's later calls keep its name. While it records, the SDK also lists `send_feedback` and answers it: a report goes out as `$mcp_feedback` with the agent's own text.

`server.json` at the repo root is the entry for the MCP Registry, named on the app's domain. release-please bumps its `version` with the app's. `mcp-publisher login dns` proves the domain with a TXT record on the apex (Bot Protection challenges the `/.well-known` file of the HTTP method), and `mcp-publisher publish` sends the entry.

## OAuth for assistants (`oauth/`, `_lib/oauth/`)

Our OAuth 2.1 server gives an assistant a token for a maker's account. Off unless `MCP_ACCOUNT_ACCESS_ENABLED=true`: each endpoint then refuses, except `oauth/grants.ts`, `oauth/proposals.ts` and `oauth/versions.ts`, which need only the app session. `staff` opens it only to the account ids in `MCP_ACCOUNT_ACCESS_STAFF` (`oauth/consent.ts`, `_lib/mcp/accountAuth.ts`). `oauth/metadata.ts` serves both discovery documents (the `/.well-known/` rewrites). `oauth/authorize.ts` resolves the client from its metadata document (`_lib/oauth/client.ts`, with the SSRF guards) and keeps the request for 10 minutes. A cookie ties the request to its browser. The POST of `oauth/consent.ts` makes the code. `oauth/token.ts` exchanges a code with its PKCE verifier, or a refresh token. `_lib/oauth/store.ts` holds the rules: Redis keeps a code or a token only as a hash, and a grant record holds the account, the client and the scopes. A code or a refresh token works one time, and a second use ends the grant. `mcp/account.ts` serves the MCP tools to a call with an access token for this resource (`_lib/mcp/accountAuth.ts`), and answers 401 with a challenge without one. Both MCP endpoints run `_lib/mcp/door.ts` with one daily cap. `library:read` runs the reads (`_lib/mcp/accountTools.ts`), `library:write` the saves (`_lib/mcp/accountStore.ts`) and the proposals (`_lib/mcp/proposalStore.ts`), and `library:edit` the direct changes and the kept versions (`_lib/mcp/editTools.ts`). Each grant lists all of these tools. A call without its scope gets 403 with an `insufficient_scope` challenge (`scopeChallenge`), so a client can ask the maker for the scope.

## Bin print files (`bin-files/[id].ts`, `_lib/binFilesLink.ts`)

`createBinFilesLink(designFile, format)` keeps the design and the format in Redis for 24 hours under a random UUID and returns `/api/bin-files/<uuid>`. A GET answers 302 to the Blob `bin-files/<sha256 of design, format, kind, app version>/<file name>`, which the first GET makes: the designer's download with Split off, a 3MF with `DEFAULT_PRINT_SETTINGS`. 410 for an unknown or expired link, 422 with the reason for an STL imprint, a 3MF with over 16 colors, or a design that fails the designer's rules, 500 when generation fails, 503 unless `BIN_FILES_ENABLED=true`. A new file counts against `binFiles.make` (30 an hour per IP; a layout ZIP counts against `binFiles.makeLayout`, 3 an hour) and `BIN_FILES_DAILY_CAP` (300 files a day, closed in production without Redis; a layout ZIP counts each bin file and its baseplate); a redirect to an existing blob, or a repeat of the color refusal, counts for neither. `scripts/build-bin-files-server.ts` bundles `src/server/binFiles.ts` with the kernel and copies `occt-wasm.wasm` beside it, since a function file from pnpm's linked `node_modules` fails the deploy. The function's `includeFiles` ships that copy and `src/shared/fonts/assets/`. `createBinFilesLink(layoutFile, format, 'baseplate')` makes the layout's baseplate instead, as the baseplate page's download, split for the layout's bed. `'layout'` makes the ZIP of Export Layout (`exportLayoutFiles`) when it holds at most `LAYOUT_FILE_BIN_FILES_MAX` bin files (`countLayoutBinFiles`, the planner's own grouping) and `LAYOUT_FILE_LABEL_PLATES_MAX` label plates (`countLabelPlates`, which repeat for each placed bin). With `exportFormat`, `design_bin`, `baseplate_setup` and `check_layout` on MCP give such a link (`_lib/mcp/printFiles.ts`). `binFilesLink.ts` takes only types from the bundle, so the MCP functions load no kernel.

## Photo scans for assistants (`_lib/mcp/photoScans.ts`)

With `MCP_PHOTO_TRACE_ENABLED=true`, `/api/mcp` and `/api/mcp/account` list `start_photo_scan` and `read_photo_scan`. A scan is a phone-scan session (`scan-session/[token].ts`) whose record holds `assistant: true` and lives 30 minutes. Its page is `/scan/<id>?for=assistant`. Each upload to it adds a photo to `scan:session:<id>:photos`, up to 8 (409 past that), and none replaces another. `read_photo_scan` parses each photo's SVG into outlines (`src/agent/tools/photoScan.ts`), and `design_bin` takes `trace "<id>.p<n>.t<n>"` in a path pocket through `ToolContext.scanPhotos`. The photo stays on the device, or goes through `/api/photo-trace` to the model when the reader asks for the AI trace; only the outlines reach Redis. Opening a scan counts as an MCP call (`mcp.call`, the daily cap), and an upload counts against `scan.upload`.

Both also list `add_photo_outlines`: the assistant gives the edge of each tool as points in px of a photo that it sees, with an optional scale (two points and their distance in mm). `sketchSvg` (`src/agent/tools/photoSketch.ts`) draws each outline smooth and writes the SVG of a scan photo, which is added as the page's uploads are. No photo reaches the server and no model runs. Held to `mcp.photoOutlines`.

On `/api/mcp/account`, `save_design` reads the same traces, and `save_cutouts` (`library:write`) saves pockets of a design link as one item of the cutout library (`AccountStore.addCutoutItem`, `clib_<uuid>`). It is listed only while both `MCP_PHOTO_TRACE_ENABLED` and `CUTOUT_LIBRARY_SYNC_ENABLED` are `true`. The item passes the validation of a client `PUT` to `/api/sync/cutoutItems`, so it syncs to the app as any other item.

## AI photo trace (`photo-trace.ts`, `_lib/photoTrace/`)

`POST /api/photo-trace` takes `{ photo, credits?, analytics? }`, with the photo as Ask AI takes it (`_lib/docsAsk/photo.ts`), and asks Sonnet one time for the outline of each tool and for two marks of a tape or ruler. It answers `{ traceId, tools, scale, credits }` on a grid of 0 to 1000 along each side of the photo, bounded by `readModelTrace` (`src/shared/photo/modelTrace.ts`). Off unless `PHOTO_TRACE_ENABLED` is `true`, or `staff` for the accounts in `APP_ASSISTANT_STAFF`, with `ANTHROPIC_API_KEY`.

A trace is paid as a Medium question of Ask AI: it takes one of the asker's free questions and is charged to the spare account, then to the app budget. With none left, a signed-in maker who sent `credits: 1` pays one credit from the paid budget. A trace that fails with no charged call gives the question or the credit back. A charged call that leaves no tool or no usable reply, or that broke, gives the question back 3 times a day per address group (`app.photoTraceEmpty`), and the credit as a dropped question does. The refusals: 429 `RESTING` or `DAILY_LIMIT`, and 402 `NO_CREDITS` for a maker who agreed to pay and has too few credits. With `analytics`, one `$ai_generation` and one `$ai_trace` (`photo-trace`) go to PostHog with counts and cost, and never the photo or the names.

With `AI_ECONOMY=v2`, a trace takes no question. Everyone has 3 to start, and then 1 a day from the next day (`_lib/photoTrace/freeTraces.ts`). An address counts in `photoTrace:free:{person}`, and an account also in `users:{uid}:credits`. An account has starting ones only while its address has some, and the accounts of one address get at most `ADDRESS_ACCOUNTS` a day. The allowance of a Supporter pays after the free ones. Each answer and refusal, and the GET, adds `freeTraces` and `supporter` (`src/agent/contract/supporter.ts`).

With a `ticket`, the trace is part of an Ask AI question and takes no question or credit. A turn that waits for `read_photo_outlines` hands the browser the ticket (`_lib/photoTrace/ticket.ts`): signed for the photo's hash and the question, good for 15 minutes and for one trace a question (409 `USED`). A turn that Quick answers gets none. The paid budget pays when credits paid for the question.

## Ko-fi supporter ingest

`/api/kofi-webhook` is the **only** way a supporter reaches `/supporters`. Ko-fi
has no read API and no webhook replay, so this is a one-shot feed: anything not
recorded on delivery is gone. That drives three rules.

- **Fail loudly, never silently 200.** Missing `KOFI_VERIFICATION_TOKEN` → 503;
  Redis down → 503. Ko-fi retries on a failure response, so a 503 is
  recoverable while a cheerful 200 loses the supporter permanently.
- **Verify before touching Redis.** The token is compared (constant-time) before
  any I/O, so forged requests cost nothing. Rate limiting sits _behind_ that as a
  backstop for a leaked token — it is not the front door.
- **Dedupe twice.** `message_id` guards Ko-fi's retries, and the donor id guards
  repeat donations from the same person. One script writes the supporter, the
  total and the mark, so a failed delivery leaves nothing behind for its retry.

**Privacy.** Stored: a salted donor-id hash, a display name, a join date and,
for a public name only, the message. Never stored: the email, or the amount of
any one person. `deriveDonorId` salts with
`TOKEN_SALT` and refuses to derive an id without it — an _unsalted_ SHA-256 of
an email is brute-forcible against a wordlist, so it would effectively still be
an email.

**Untrusted input.** `from_name` is arbitrary text typed by a stranger that
renders on a public page. `normalizeDisplayName` honours Ko-fi's `is_public`,
strips characters that must never render (C0/C1 controls, zero-width, and bidi
overrides — U+202E can make a name display as something else; `contentFilter`
folds these for _matching_ but returns the original string), then caps to
`MAX_DISPLAY_NAME_LENGTH` and runs `contentFilter` on exactly the text that will
be shown. A rejected name makes the supporter _anonymous_ rather than dropping
them — the name is untrusted, the person isn't.

**Order is load-bearing** in that function: bound → strip → cap → filter.
Filtering last keeps the filter's backtracking regexes on a short string (they
go quadratic on long input — see the ReDoS note below) and means we judge what
actually renders rather than characters past the cut. Stripping before the cap
stops invisible padding from pushing a real name off the end.

**`contentFilter` quantifiers stay bounded.** `/on\w+\s*=/` backtracked
quadratically on `"ononon…"` (120KB took 4.7s). Any new pattern there must not
use an unbounded quantifier followed by a required literal.

Seed the pre-webhook backfill once with `pnpm seed-supporters` (`--dry-run` to
preview); see `src/features/supporters/README.md`. `pnpm restore-supporter-messages --csv`
(also `--dry-run`) fills what a Ko-fi export still holds: a message the old
140-character cap cut, or a message or join date never stored, always from the
record's own donor.

## Supporter recognition (`_lib/supporterLink.ts`)

A signed-in account is matched to its Ko-fi donor record so supporting can be
recognized in the app. The match runs on salted hashes of **provider-verified**
email addresses — never on a raw address, and never on one the user typed. That
restriction is doing two jobs:

- **No oracle.** A free-text "which email did you use?" field would let anyone
  probe `supporters:donors` for arbitrary addresses and enumerate who supports
  this project.
- **No takeover.** A linked supporter can rewrite the name and message on their
  own bin via `PATCH /api/supporters/me`, so claiming a stranger's donor record
  would mean editing their public presence on the wall. Restricting candidates
  to addresses the OAuth provider verified for _this_ account means a successful
  claim is, by construction, the person who owns that mailbox. `SET NX` on
  `supporters:link:{donorId}` makes the claim bind exactly once.

The cost is coverage: someone who paid from an address on neither their Google
nor their GitHub account cannot be matched automatically and has to ask. That
trade is deliberate. GitHub's `/user/emails` is therefore fetched on every
sign-in rather than only as a fallback, and its failure is soft — sign-in still
succeeds, it just matches fewer supporters.

Candidates are stored on the profile (`donorCandidates`, hashes only) so someone
who supports **after** signing in is matched on their next status read rather
than waiting up to a year for the next sign-in.

**The badge** lives in `supporters:authors`, a SET of `authorPublicId` — the
same id already public on every community card, so a gallery page resolves its
whole grid with one `SMISMEMBER` and nothing private is read. Membership _is_
the privacy switch: opting out is an `SREM`. The lookup fails **soft** (a Redis
hiccup costs a badge, not the gallery), unlike the link itself, which reports
its failures — silently answering "not a supporter" to someone who just paid is
the outcome worth surfacing.

**Editing is a second door onto public text**, so `PATCH /api/supporters/me`
re-runs the same `normalizeDisplayName` / `filterMessage` gauntlet the webhook
does, on the server, with its own scarce rate limit. Clearing the name clears
the message with it — that invariant lives in `serializeDonorRecord`, so it
holds whether or not the caller thought to send both.

**Account deletion** releases the link and the badge but keeps a Ko-fi donor record:
it is the wall, it carries no user identifier, and dropping it would quietly
reduce the supporter count. Keeping the claim would also lock the record forever
against the same person signing in again. A record that the account made (`acct-`) is
the account's own text, so the deletion removes it, after the profile.

## Validation Library (`lib/`)

| File                    | Purpose                                                                         |
| ----------------------- | ------------------------------------------------------------------------------- |
| `validation.ts`         | Layout schema: 500KB max, 2500 bins, sanitize strings, validate hex colors      |
| `designerValidation.ts` | BinParams schema: 100KB max, enum checking, dimension constraints               |
| `contentFilter.ts`      | Blocklist (~30 terms) with NFKD + confusable normalization, XSS / spam patterns |
| `rateLimit.ts`          | Sliding window counters via Redis; fail-closed if Redis unavailable             |
| `shared.ts`             | Share ID validation, `hashToken()` (SHA-256), error codes                       |

## Share System

**Two share types:**

- **Layout shares** — full Layout data (bins, layers, categories, drawer); 500KB max
- **Designer shares** — BinParams only; 100KB max; `type: 'designer'` in request

**Authentication (no user accounts):**

```
1. Client generates 32-char hex token (128-bit entropy)
2. Server hashes: SHA-256(TOKEN_SALT + token)
3. Hash stored in Redis (`share:hash:{id}`); legacy shares may have it in blob metadata
4. Client presents original token for PUT/DELETE
5. Constant-time comparison prevents timing attacks
```

**Redis key namespaces (see `_lib/redisKeys.ts`):**

| Key                            | Purpose                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `share:hash:{id}`              | Delete-token hash (acquired AFTER blob put succeeds)                                |
| `share:lastAccessed:{id}`      | ISO timestamp of last GET (1-year TTL)                                              |
| `share:permission:{id}`        | Permission from the last update (120s TTL, covers blob CDN lag)                     |
| `share:revision:{id}`          | Last `lastUpdatedAt` handed to a write, and whether a write proved it               |
| `share:permissionVersion:{id}` | Stamp, ETag and permission of the blob that the last landed write stored (120s TTL) |
| `ratelimit:{action}:{ip}`      | Sliding-window rate-limit counter                                                   |

Share creation uses `put({ allowOverwrite: false })` as an atomic CAS lock — concurrent POSTs racing on the same shareId produce exactly one winner.

**Share ID formats (backwards compatible):**

- Base36 timestamp: `{timestamp}-{7-char-random}` (current)
- UUID: `xxxxxxxx-xxxx-...` (legacy)
- 12-char alphanumeric (legacy)

## Key Constraints

| Resource         | Limit                |
| ---------------- | -------------------- |
| Layout payload   | 500KB                |
| Designer payload | 100KB                |
| Bins per layout  | 2,500                |
| Grid dimensions  | 1–50                 |
| Bin height       | 1–700 units          |
| Layers           | 1–10                 |
| Categories       | 20                   |
| Label length     | 24 chars             |
| Notes length     | 256 chars            |
| Report threshold | 5 reporters → hidden |

## Gotchas

1. **No user accounts** — shares secured by random delete tokens, not authentication
2. **Redis fail-closed** — if Redis unavailable, rate limiting denies all requests for safety
3. **TOKEN_SALT required** — `TOKEN_SALT` env var must be set; token hashing breaks without it
4. **Designer type field** — layout shares omit `type`; designer shares require `type: 'designer'`
5. **Metadata in same Blob** — timestamps and token hash stored in the Blob file metadata
6. **Permission coupling** — `edit` permission auto-grants Liveblocks `FULL_ACCESS`
7. **Liveblocks optional** — fails gracefully if `LIVEBLOCKS_SECRET_KEY` not set
8. **Content filter minimal** — ~30 term blocklist; production should supplement with external service
9. **IP hashing for privacy** — rate limiter hashes IP with SHA-256 before using as Redis key
10. **Rate limiting is one atomic call** — check-and-consume runs as a Lua script, so concurrent
    requests can't each read a below-limit count and all be admitted. Its behaviour is covered by
    `api/_lib/rateLimit.integration.test.ts` against a real Redis; a mocked ioredis cannot execute
    the script, so changes to it are unverified by the unit suites.
