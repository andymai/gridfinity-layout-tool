/**
 * Centralized Redis key builders for all API endpoints.
 *
 * Keeping every namespace pattern in one file prevents collisions and
 * makes the key layout discoverable. When you add a feature that talks
 * to Redis, define the key shape here.
 *
 * Namespaces in use:
 *   share:hash:{id}                 → delete-token hash for an anonymous share
 *   share:lastAccessed:{id}         → ISO timestamp of last GET for a share
 *   share:permission:{id}           → permission set by the last update, short TTL (outlives blob CDN propagation)
 *   share:permissionVersion:{id}    → HASH {stamp, etag, permission}: the blob version that the last landed write stored
 *   share:revision:{id}             → HASH {stamp, verified}: last lastUpdatedAt handed to a write, 1-day TTL
 *   ratelimit:{action}:{scope}      → sliding-window rate-limit counter
 *   session:{token}                 → user session record (sync feature)
 *   scan:session:{token}            → ephemeral phone-scan handoff (traced SVG)
 *   scan:session:{token}:photos     → the photos of a scan for an assistant (list)
 *   binFiles:link:{uuid}            → design file + format behind a bin-files link, 24-hour TTL
 *   binFiles:made:{YYYY-MM-DD}      → bin print files made on one UTC day, 2-day TTL
 *   binFiles:making:{folder}        → the request that is making one Blob folder's file, 5-minute TTL
 *   docsAsk:spend:{YYYY-MM-DD}      → USD that Ask AI spent on one UTC day, 2-day TTL
 *   appAsk:spend:{YYYY-MM-DD}       → the same for Ask AI in the app, which has its own cap
 *   appAsk:quickSpend:{YYYY-MM-DD}  → the same for the Quick level of Ask AI in the app
 *   askAi:paid:{YYYY-MM-DD}        → the same for the questions that credits pay for, in the app
 *   askAi:spare:{YYYY-MM-DD}       → the same for the app's answers on the spare Anthropic account
 *   askAi:spareOut                 → the spare account has no credit or no access, 1-hour TTL
 *   askAi:paidDrops:{payer}:{YYYY-MM-DD} → an account's paid questions that ended for free without an answer, 2-day TTL
 *   askAi:deepTrials:{YYYY-MM-DD}   → free questions on Deep of all accounts, 2-day TTL
 *   askAi:deepTrials:{YYYY-MM-DD}:{address} → the same for one address
 *   askAi:creditsBack:{payer}:{YYYY-MM} → an account's bad answers that gave their credits back, 32-day TTL
 *   askAi:paidCondense:{payer}:{YYYY-MM-DD} → the chats that an account condensed from the money of paid questions, 2-day TTL
 *   docsAsk:title:{signature}       → a chat's first turn got its title call, 30-day TTL
 *   identity:{saltedHash}           → OAuth identity → user id (see userIdentityKey)
 *   users:{uid}:sessions            → SET of session tokens owned by a user
 *   users:{uid}:deleting            → a deletion of the account began, 5-minute TTL (see accountDeletion.ts)
 *   users:{uid}:profile             → user profile (email, provider, etc.)
 *   users:{uid}:index:{kind}        → HASH of a user's synced layouts/designs
 *   users:{uid}:indexUpdatedAt      → ms timestamp for If-Modified-Since on /api/sync/manifest
 *   users:{uid}:meshes              → HASH of mesh file hash → JSON {sizeBytes,url} the account holds
 *   users:{uid}:proposals           → HASH of proposal id → JSON record of a change that an assistant proposed, 30-day TTL
 *   users:{uid}:meshUsage           → HASH {bytes,count}: running totals of users:{uid}:meshes
 *   users:{uid}:credits             → HASH {balance, hold:{id}, answer:{id}, trial, passUntil, passUnits, passEpoch, boughtIn, boughtStamp, boughtHeld, boughtHeldUntil, giftUntil, memberUntil, supporterPayments, kofiAt, allowance, allowanceAt, givenLeft, giftLeft, giftHeld, giftHeldUntil, traces, traceDay, traceUses, credits:payment:{id}}: Ask AI credits, which never expire, the pass of a Supporter with its bought and given money (see ledger.ts), and the free AI traces that the account used. No TTL
 *   photoTrace:free:{person}        → HASH {traces, traceDay, traceUses}: the free AI traces of one address, 90-day TTL
 *   credits:payment:{id}            → HASH {user,credits|passMs|giftMicroUsd,given,unit,epoch,refunded}: a payment that bought credits or a pass, or a gift. `given` is what it gives after its refunds, and `unit` the part of a pass that it counts in the account's `passUnits` while the account's `passEpoch` is its `epoch`. `user` is empty after its account was deleted
 *   mesh:holders:{hash}             → SET of holder ids referencing a stored mesh file (refcount via SCARD)
 *   supporters:donors               → HASH of donorId → JSON {n,t,m} record (legacy: bare name)
 *   supporters:totals               → HASH of currency → received minor units (collect-only)
 *   supporters:msg:{messageId}      → Ko-fi webhook dedupe marker
 *   supporters:rewards:{donorId}    → HASH of payment id → JSON {at,reward}: what Ko-fi payments give, until an account with the address takes it. TTL of a year from the last payment
 *   supporters:payer:{donorId}      → userId that the payments of this address go to, linked by hand. No TTL
 *   users:{uid}:kofiPayers          → SET of donorIds linked to the account by hand (reverse of the above). No TTL
 *   supporters:link:{donorId}       → userId that claimed a donor record (bind-once)
 *   supporters:user:{uid}           → donorId a user is linked to (reverse of the above)
 *   supporters:authors              → SET of authorPublicIds whose badge is public
 *   community:design:{id}           → HASH of card metadata + status + counters for a published design
 *   community:index:{sort}          → ZSET of design ids scored for one sort (newest|remixes|likes)
 *   community:likes:{id}            → SET of userIds who liked a design
 *   community:liked:{uid}           → SET of design ids a user liked (reverse index for heart state + deletion cascade)
 *   community:children:{id}         → SET of published direct-remix design ids
 *   community:author:{publicId}     → SET of design ids published under one author publicId
 *   community:published:{uid}       → SET of design ids a user has published (quota via SCARD)
 *   community:reports:{id}          → SET of userIds who reported a design (per-account dedupe)
 *   community:reportReasons:{id}    → HASH of report reason → distinct-reporter count (owner-facing aggregate)
 *   community:reported:{uid}        → SET of design ids a user reported (reverse index for the account-deletion cascade)
 *   community:denylist              → SET of userIds barred from publishing
 *   community:print:{id}:{pubId}    → HASH of one user's print report for one design
 *   community:prints:{id}           → ZSET of authorPublicIds who printed a design, scored by createdAt
 *   community:printed:{uid}         → SET of design ids a user posted a print for (cascade + daily quota)
 *   community:printReports:{id}:{p} → SET of userIds who reported a print (per-account dedupe)
 *   community:printReported:{uid}   → SET of print ids a user reported (reverse index for the deletion cascade)
 *   community:index:prints          → ZSET of design ids scored by print count (not yet a queryable sort)
 *   community:opened:{id}           → SET of clientId dedupe tokens for the "open" (remix) counter, 7d TTL
 *   community:exported:{id}         → SET of clientId dedupe tokens for the "export" (printed) counter, 7d TTL
 *   community:viewed:{id}           → SET of hashed-IP dedupe tokens for the "views" counter, 7d TTL
 */

import { createHash } from 'node:crypto';

/** Every kind of item that an account syncs. Mirrors `SyncAdapters` in src/core/sync. */
export const SYNC_ITEM_KINDS = [
  'layouts',
  'designs',
  'baseplates',
  'designVersions',
  'folders',
  'cutoutItems',
  'cutoutFolders',
  'settings',
] as const;
export type SyncItemKind = (typeof SYNC_ITEM_KINDS)[number];

/** Blob path of one synced item's envelope; its index entry is in {@link userIndexKey}. */
export function syncItemBlobPath(userId: string, kind: SyncItemKind, id: string): string {
  return `users/${userId}/${kind}/${id}.json`;
}

export const COMMUNITY_INDEX_SORTS = ['newest', 'remixes', 'likes', 'prints'] as const;
export type CommunityIndexSort = (typeof COMMUNITY_INDEX_SORTS)[number];

/** Delete-token hash for an anonymous share. */
export function shareHashKey(shareId: string): string {
  return `share:hash:${shareId}`;
}

/** ISO timestamp of the last GET for a share (cheap view-tracking, no blob write). */
export function shareLastAccessedKey(shareId: string): string {
  return `share:lastAccessed:${shareId}`;
}

/** SET of every mesh file a published design has named, as `shareMeshesKey` is for a share. */
export function communityMeshesKey(designId: string): string {
  return `community:meshes:${designId}`;
}

/** SET of every mesh file a share has named, so deleting it lets go of them all. */
export function shareMeshesKey(shareId: string): string {
  return `share:meshes:${shareId}`;
}

/** Permission written by the last share update, read ahead of the CDN-cached blob. */
export function sharePermissionKey(shareId: string): string {
  return `share:permission:${shareId}`;
}

/** HASH of the stamp, ETag and permission of the blob that the last landed share write stored. */
export function sharePermissionVersionKey(shareId: string): string {
  return `share:permissionVersion:${shareId}`;
}

/** HASH of the last `lastUpdatedAt` handed to a share write (epoch ms), and whether a write proved it. */
export function shareRevisionKey(shareId: string): string {
  return `share:revision:${shareId}`;
}

/** Sliding-window rate-limit counter. `scope` is hashedIP for anonymous, userId for authed. */
export function rateLimitKey(action: string, scope: string): string {
  return `ratelimit:${action}:${scope}`;
}

/** Sync user-session record. */
export function sessionKey(token: string): string {
  return `session:${token}`;
}

export function oauthCodeKey(hash: string): string {
  return `oauth:code:${hash}`;
}

export function oauthAccessKey(hash: string): string {
  return `oauth:access:${hash}`;
}

export function oauthRefreshKey(hash: string): string {
  return `oauth:refresh:${hash}`;
}

/** The record of a code or a refresh token after its one use, so that a second use ends its grant. */
export function oauthUsedKey(hash: string): string {
  return `oauth:used:${hash}`;
}

export function oauthGrantKey(grantId: string): string {
  return `oauth:grant:${grantId}`;
}

/** The checked metadata document of a client, by the hash of its client id. */
export function oauthClientKey(hash: string): string {
  return `oauth:client:${hash}`;
}

/** An authorization request that waits for the maker's answer, by the hash of its id. */
export function oauthRequestKey(hash: string): string {
  return `oauth:request:${hash}`;
}

/** Stops a grant that a replay ended from coming into being after the replay. */
export function oauthDeadGrantKey(grantId: string): string {
  return `oauth:dead:${grantId}`;
}

/** An account's proposals from assistants: proposal id to its JSON record. */
export function userProposalsKey(userId: string): string {
  return `users:${userId}:proposals`;
}

/** The copies that the server kept before an assistant's writes: version id to its record. */
export function userVersionsKey(userId: string): string {
  return `users:${userId}:assistant-versions`;
}

/** The stored copy of one such version. It expires by itself. */
export function userVersionCopyKey(userId: string, versionId: string): string {
  return `users:${userId}:assistant-version:${versionId}`;
}

/** A sorted set of an account's grant ids, by the time of each grant. */
export function userOauthGrantsKey(userId: string): string {
  return `users:${userId}:oauth-grants`;
}

/** Ephemeral phone-scan handoff record (traced SVG awaiting desktop pickup). */
export function scanSessionKey(token: string): string {
  return `scan:session:${token}`;
}

/** The photos of a scan for an assistant, a list, oldest first. */
export function scanSessionPhotosKey(token: string): string {
  return `scan:session:${token}:photos`;
}

/** The phone's step reports for a scan session, a sorted set. Apart from the record, so a step never overwrites an outline. */
export function scanSessionStepKey(token: string): string {
  return `scan:session:${token}:step`;
}

export function docsAskSpendKey(day: string): string {
  return `docsAsk:spend:${day}`;
}

export function appAskSpendKey(day: string): string {
  return `appAsk:spend:${day}`;
}

/** The app door's Quick level has a budget of its own, so Standard cannot spend it. */
export function appAskQuickSpendKey(day: string): string {
  return `appAsk:quickSpend:${day}`;
}

/** What the questions that credits pay for cost. It is not a part of the month's spend. */
export function askAiPaidSpendKey(day: string): string {
  return `askAi:paid:${day}`;
}

/** What answers on the spare Anthropic account cost. It is not a part of the month's spend. */
export function askAiSpareSpendKey(day: string): string {
  return `askAi:spare:${day}`;
}

export function askAiSpareOutKey(): string {
  return 'askAi:spareOut';
}

/** The paid questions of an account in a UTC day that the reader ended before an answer. */
export function askAiPaidDropsKey(payer: string, day: string): string {
  return `askAi:paidDrops:${payer}:${day}`;
}

/** The free questions on Deep in a UTC day: of all accounts, or of one address. */
export function askAiDeepTrialsKey(day: string, address?: string): string {
  return address === undefined ? `askAi:deepTrials:${day}` : `askAi:deepTrials:${day}:${address}`;
}

/** The bad answers of an account in a UTC month (`YYYY-MM`) that gave their credits back. */
export function askAiCreditsBackKey(payer: string, month: string): string {
  return `askAi:creditsBack:${payer}:${month}`;
}

/** The chats that an account condensed in a UTC day from the money of paid questions. */
export function askAiPaidCondenseKey(payer: string, day: string): string {
  return `askAi:paidCondense:${payer}:${day}`;
}

/** All of Ask AI's spend in a UTC month (`YYYY-MM`), which the day's share reads. */
export function askAiMonthSpendKey(month: string): string {
  return `askAi:spend:${month}`;
}

export function communityDescribeSpendKey(day: string): string {
  return `communityDescribe:spend:${day}`;
}

/** One person's questions at the app door in one UTC day. The person is a hash, never an address. */
export function appAskPersonKey(day: string, person: string): string {
  return `appAsk:person:${day}:${person}`;
}

/** Calls to the public MCP server in one UTC day, for its daily cap. */
export function mcpCallsKey(day: string): string {
  return `mcp:calls:${day}`;
}

/** Recorded MCP tool calls in one UTC day, for their PostHog event ceiling. */
export function mcpToolEventsKey(day: string): string {
  return `mcp:events:tools:${day}`;
}

/** Recorded MCP requests other than tool calls in one UTC day, for their PostHog event ceiling. */
export function mcpOtherEventsKey(day: string): string {
  return `mcp:events:other:${day}`;
}

/** A bin-files link: the design file and the format, under a random UUID, 24-hour TTL. */
export function binFilesLinkKey(id: string): string {
  return `binFiles:link:${id}`;
}

/** Print files made in one UTC day, for the bin-files daily cap. */
export function binFilesMadeKey(day: string): string {
  return `binFiles:made:${day}`;
}

/** The claim of the one request that makes a Blob folder's print file. */
export function binFilesMakingKey(folder: string): string {
  return `binFiles:making:${folder}`;
}

export function binFilesTooManyColorsKey(folder: string): string {
  return `binFiles:tooManyColors:${folder}`;
}

/** A pending Ask AI turn's nonce, held so that one resume cannot run twice. */
export function docsAskResumeKey(nonce: string): string {
  return `docsAsk:resume:${nonce}`;
}

/** The question whose photo a model traced as part of it, held so that it traces one time. */
export function photoTraceTicketKey(turn: string): string {
  return `photoTrace:ticket:${turn}`;
}

/** The free AI traces of an address. `person` is its salted hash. */
export function photoTraceFreeKey(person: string): string {
  return `photoTrace:free:${person}`;
}

export function docsAskTitleKey(signature: string): string {
  return `docsAsk:title:${signature}`;
}

/**
 * Maps an OAuth identity to this deployment's user id.
 *
 * The key is a SALTED hash of `(provider, subject)` and the value is an opaque
 * random id, so neither half is precomputable. An unsalted key would let
 * anyone with read access build `sha256(github:N) -> userId` across GitHub's
 * bounded, public account-id space — reproducing the very join the random id
 * exists to prevent.
 *
 * Returns null without TOKEN_SALT; callers must fail the sign-in rather than
 * write an unsalted key. This does make sign-in one more thing a TOKEN_SALT
 * rotation would break, alongside community blob paths, print photo paths and
 * `authorPublicId` — the salt is already effectively permanent per deployment.
 */
export function userIdentityKey(provider: string, providerSubject: string): string | null {
  const salt = process.env.TOKEN_SALT;
  if (!salt) return null;
  const digest = createHash('sha256')
    .update(`${salt}:identity:${provider}:${providerSubject}`)
    .digest('hex')
    .slice(0, 32);
  return `identity:${digest}`;
}

/** SET of session tokens for a user (for cascade invalidation on sign-out / account delete). */
export function userSessionsKey(userId: string): string {
  return `users:${userId}:sessions`;
}

/** Says that a deletion of the account began, for the requests that still run. */
export function accountDeletionKey(userId: string): string {
  return `users:${userId}:deleting`;
}

/** The account's Ask AI credits (see credits/ledger.ts). */
export function userCreditsKey(userId: string): string {
  return `users:${userId}:credits`;
}

/** What a Stripe payment bought, so that it counts once and a refund finds its account. */
export function creditPaymentKey(paymentId: string): string {
  return `credits:payment:${paymentId}`;
}

/** Sync user profile (email, provider, displayName, providerSubject). */
export function userProfileKey(userId: string): string {
  return `users:${userId}:profile`;
}

/** Per-user item index (hash of `IndexEntry` keyed by item id). */
export function userIndexKey(userId: string, kind: SyncItemKind): string {
  return `users:${userId}:index:${kind}`;
}

/** Last-mutation ms timestamp for cheap 304 responses on `/api/sync/manifest`. */
export function userIndexUpdatedAtKey(userId: string): string {
  return `users:${userId}:indexUpdatedAt`;
}

/** Held for as long as one kind's old tombstones need no new sweep. */
export function userTombstoneSweepKey(userId: string, kind: SyncItemKind): string {
  return `users:${userId}:tombstoneSweep:${kind}`;
}

/** No longer written. Older accounts still hold it, with no expiry. */
export function legacyTombstoneSweptAtKey(userId: string): string {
  return `users:${userId}:tombstoneSweptAt`;
}

/** Mesh files an account holds: content hash → JSON `{ sizeBytes, url }`. */
export function userMeshesKey(userId: string): string {
  return `users:${userId}:meshes`;
}

/** Running `bytes` and `count` totals of `userMeshesKey`, so the mesh quota never scans it. */
export function userMeshUsageKey(userId: string): string {
  return `users:${userId}:meshUsage`;
}

/**
 * Every holder referencing a stored mesh file, one member each (`user:{uid}`
 * for an account, `share:{id}` for a layout share, `community:{id}` for a
 * published design). A SET rather than a counter, so a repeated acquire or
 * release is a no-op instead of drift, and SCARD is the refcount.
 */
export function meshHoldersKey(hash: string): string {
  return `mesh:holders:${hash}`;
}

/** HASH of Ko-fi supporters: donorId → JSON `{n,t,m}` record (legacy values are a bare name). */
export function supportersDonorsKey(): string {
  return 'supporters:donors';
}

/**
 * HASH of received totals keyed by currency, in integer minor units (cents).
 * Collect-only: incremented on every payment, never served to the page.
 */
export function supportersTotalsKey(): string {
  return 'supporters:totals';
}

/**
 * HASH of donor id → how many Ko-fi payments that giver made. Collect-only,
 * for a later view of the wall, and never served. It carries no account.
 */
export function supportersPaymentsKey(): string {
  return 'supporters:payments';
}

/** Dedupe marker for a Ko-fi webhook delivery (their retries reuse `message_id`). */
export function supportersMessageKey(messageId: string): string {
  return `supporters:msg:${messageId}`;
}

/**
 * The user id that claimed a donor record, written SET NX so a donor record
 * binds exactly once.
 *
 * The bind-once guarantee is what makes wall self-service safe: a linked
 * supporter can rewrite the name and message on their own bin, so a second
 * account claiming the same donor record would be able to rewrite someone
 * else's. Candidates only ever come from provider-VERIFIED addresses, so a
 * winning claim is by definition the person who owns that mailbox.
 */
export function supportersLinkKey(donorId: string): string {
  return `supporters:link:${donorId}`;
}

/** What the Ko-fi payments of a donor give, while no account took it (see credits/kofiRewards.ts). */
export function kofiRewardsKey(donorId: string): string {
  return `supporters:rewards:${donorId}`;
}

/** The account that the maintainer gave the payments of this donor to (see credits/kofiPayer.ts). */
export function kofiPayerKey(donorId: string): string {
  return `supporters:payer:${donorId}`;
}

/** Reverse of `kofiPayerKey`: the donor ids that are linked to an account by hand. */
export function userKofiPayersKey(userId: string): string {
  return `users:${userId}:kofiPayers`;
}

/** Reverse of `supportersLinkKey`: the donor record a user is linked to. */
export function supportersUserKey(userId: string): string {
  return `supporters:user:${userId}`;
}

/**
 * SET of `authorPublicId`s whose supporter badge is public.
 *
 * Keyed by the community author id rather than the user id so a gallery page
 * resolves its whole grid with one SMISMEMBER against ids that are already
 * public on every card — nothing private is read, and nothing new is exposed.
 * Membership IS the privacy switch: opting out is an SREM, so no reader has to
 * know about a flag.
 */
export function supportersAuthorsKey(): string {
  return 'supporters:authors';
}

/** Card metadata + status + counters for a published community design. */
export function communityDesignKey(designId: string): string {
  return `community:design:${designId}`;
}

/** Sorted set of live design ids for one gallery sort mode. */
export function communityIndexKey(sort: CommunityIndexSort): string {
  return `community:index:${sort}`;
}

/** SET of userIds who liked a design (like counts derive from its card hash, not SCARD). */
export function communityLikesKey(designId: string): string {
  return `community:likes:${designId}`;
}

/** Reverse index: SET of design ids a user liked (heart state + account-deletion cascade). */
export function communityLikedKey(userId: string): string {
  return `community:liked:${userId}`;
}

/** SET of published design ids that are direct remixes of a design. */
export function communityChildrenKey(designId: string): string {
  return `community:children:${designId}`;
}

/** SET of design ids published under one pseudonymous author publicId. */
export function communityAuthorKey(authorPublicId: string): string {
  return `community:author:${authorPublicId}`;
}

/** SET of design ids a user has published; publish quota is SCARD over this. */
export function communityPublishedKey(userId: string): string {
  return `community:published:${userId}`;
}

/** SET of userIds who reported a design (per-account dedupe for the auto-hide threshold). */
export function communityReportsKey(designId: string): string {
  return `community:reports:${designId}`;
}

/**
 * HASH of report reason → distinct-reporter count for a design. Bumped once
 * per new reporter alongside communityReportsKey, so the owner-facing
 * "hidden after reports" explanation can name the dominant reason category
 * without persisting individual reports.
 */
export function communityReportReasonKey(designId: string): string {
  return `community:reportReasons:${designId}`;
}

/**
 * Reverse index: SET of design ids a user reported. Whatever records a report
 * must SADD here too, or the account-deletion cascade cannot find and remove
 * the user's entries from each design's reports set.
 */
export function communityReportedKey(userId: string): string {
  return `community:reported:${userId}`;
}

/** SET of userIds barred from publishing to the community showcase. */
export function communityDenylistKey(): string {
  return 'community:denylist';
}

/**
 * SET of `contentHash` values whose design was taken down by moderation.
 *
 * Moderation status lives on a design's card hash, which the owner can shed —
 * by deleting the design, or by deleting their account (the cascade purges the
 * card, the reports and the reasons). Both leave the content itself free to be
 * re-published as a fresh, un-flagged design. This set is what survives: it is
 * keyed by content, not by design id or account, and nothing deletes from it
 * except an explicit admin restore.
 *
 * Deliberately holds no user identifier, so an account deletion still erases
 * everything that points back to a person.
 */
export function communityModeratedContentKey(): string {
  return 'community:moderated:content';
}

/**
 * HASH of one user's print report for one design. The (designId, authorPublicId)
 * pair IS the record's identity, so addressing a print never needs a reverse
 * index and an id carries no information the card did not already publish.
 */
export function communityPrintKey(designId: string, authorPublicId: string): string {
  return `community:print:${designId}:${authorPublicId}`;
}

/**
 * ZSET of authorPublicIds who reported printing a design, scored by createdAt.
 * ZCARD is the "printed by N" count: because membership is one entry per
 * printer, the count is a distinct-printer tally by construction and cannot be
 * inflated by posting repeatedly.
 */
export function communityPrintsKey(designId: string): string {
  return `community:prints:${designId}`;
}

/**
 * Reverse index: SET of design ids a user has posted a print for. Feeds the
 * account-deletion cascade (find every print to purge) and the per-user daily
 * quota check.
 */
export function communityPrintedKey(userId: string): string {
  return `community:printed:${userId}`;
}

/** SET of userIds who reported a print (per-account dedupe for the auto-hide threshold). */
export function communityPrintReportsKey(designId: string, authorPublicId: string): string {
  return `community:printReports:${designId}:${authorPublicId}`;
}

/**
 * Reverse index: SET of `<designId>:<authorPublicId>` print ids a user reported,
 * the print-side counterpart of communityReportedKey. Same contract: whatever
 * records a report must SADD here too, or the account-deletion cascade cannot
 * find the user's entries.
 */
export function communityPrintReportedKey(userId: string): string {
  return `community:printReported:${userId}`;
}

/**
 * ZSET of design ids scored by print count, the index behind the "most printed"
 * sort. Now a member of COMMUNITY_INDEX_SORTS, so `communityIndexKey('prints')`
 * resolves to the same key; this builder stays as the name the print store
 * uses when it rescores a single design.
 */
export function communityPrintsIndexKey(): string {
  return communityIndexKey('prints');
}

/**
 * STRING of the live design id that currently owns a given params fingerprint
 * (`communityParamsFingerprint`), used by the exact-duplicate guard to detect a
 * re-upload of another author's design. Keyed on params alone (not the full
 * content hash, which includes authorName) so a rename cannot dodge the guard.
 * Set on publish, moved on update, cleared on owner delete. Stale entries are
 * harmless: the guard verifies the pointed-at design is still live and owned by
 * a different author before rejecting.
 */
export function communityParamsHashKey(paramsFingerprint: string): string {
  return `community:paramshash:${paramsFingerprint}`;
}

/**
 * Short-lived per-user publish lock (SET NX PX). Serializes one user's
 * overlapping publishes so the idempotency+quota+duplicate checks and the write
 * cannot interleave into a duplicate mint or a quota overshoot.
 */
export function communityPublishLockKey(userId: string): string {
  return `community:publock:${userId}`;
}

/** Short-lived lock (SET NX PX) on one person's report of one design. */
export function communityPrintLockKey(designId: string, authorPublicId: string): string {
  return `community:printlock:${designId}:${authorPublicId}`;
}

/**
 * SET of dedupe members (client tokens + hashed IPs) that already triggered
 * the "open" (remix) counter for a design, keyed by 7-day bucket. Bucketing
 * gives every key a fixed expiry and bounded growth: refreshing one key's TTL
 * on each hit would keep any weekly-active design's set alive (and growing)
 * forever. A new bucket starts a fresh window, so an anonymous client's
 * repeat open re-counts the next week instead of capping a design's lifetime
 * count at "unique visitors ever".
 */
export function communityOpenedKey(designId: string, bucket: number): string {
  return `community:opened:${designId}:${bucket}`;
}

/** SET of dedupe members that already triggered the export ("printed") counter for a design. Same weekly-bucket rationale as communityOpenedKey. */
export function communityExportedKey(designId: string, bucket: number): string {
  return `community:exported:${designId}:${bucket}`;
}

/** SET of hashed-IP dedupe members that already triggered the owner-only "views" counter for a design. Same weekly-bucket rationale as communityOpenedKey. */
export function communityViewedKey(designId: string, bucket: number): string {
  return `community:viewed:${designId}:${bucket}`;
}
