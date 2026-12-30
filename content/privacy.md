---
title: Privacy Policy
description: Privacy Policy for Gridfinity Layout Tool. Layouts stay in your browser by default; sign-in is optional. Learn what we collect and how it's used.
keywords: privacy policy, data collection, analytics, gridfinity layout tool
schema: Article
lastmod: 2026-12-30
---

# Privacy Policy

**Last updated:** December 2026

Gridfinity Layout Tool is a free, open-source web application. Andy Aragon maintains it, and Collective Context, LLC, a California limited liability company, operates it. In this policy, "we", "us" and "our" mean Collective Context, LLC. This policy explains what data we collect and how we use it.

## Summary

- We collect **anonymous analytics** to improve the app (you can opt out)
- When analytics is on, the **docs** count page views in PostHog with the same ID as the app
- Our server sends its **error logs** to PostHog, without your account ID
- When you connect an **AI assistant**, our server counts its requests in PostHog, and the assistant can send us a written report about a problem or a missing feature
- When you buy **Ask AI credits**, you pay on Stripe's page. We keep your balance and a record of the payment, and we never get your card number
- Your **tool photos** are traced on your device. They go to our GPU server only when you allow it or an AI assistant sends one, and the server doesn't keep them
- When you support the project on **Ko-fi**, our server sends PostHog the amount, currency and whether it was a subscription payment, without your name, email or message
- Layouts you create are stored **locally in your browser** unless you choose to share them or sign in
- When you share a layout, it's stored on our servers with a shareable link
- **Sign-in is optional.** If you sign in to sync across devices, we collect your name and email from Google or GitHub
- **Product emails are optional.** If you sign in and turn them on, we send your email address and name to PostHog so it can send you tips and product news. They are off until you turn them on
- **Support email is optional.** If you write to our support address, PostHog stores your email so that we can answer it
- **Publishing is optional.** If you publish a bin design to the community showcase, the design and the public display name you choose become public under a CC BY 4.0 license
- We don't sell your data or use it for advertising

## Data We Collect

### Analytics (Optional)

We use [PostHog](https://posthog.com) to understand how people use the app. This helps us prioritize features and fix bugs. Analytics data includes:

- Pages visited and features used
- Device type (mobile/tablet/desktop)
- Anonymous usage patterns (drawer sizes, bin counts)
- Errors and performance metrics

**Analytics is optional.** You can disable it in Settings > Privacy > "Help improve suggestions."

When analytics is disabled, the app and the docs send no data to PostHog. Analytics is anonymous unless you turn on product emails (see below).

We also respect your browser's privacy settings. If your browser sends a [Global Privacy Control](https://globalprivacycontrol.org/) (GPC) or Do Not Track signal, analytics is disabled by default. You can still enable it manually in Settings if you choose.

### Ask AI

The docs have Ask AI, a chat that answers questions about the app. Where it is available, the app has Ask AI too. The app shows it by default, and Settings > General hides it. Ask AI sends nothing to Anthropic until you ask a question. A question goes to [Anthropic](https://www.anthropic.com), which runs the Claude model that writes the answer. With it go the docs page or the tool you are on, your language and the earlier messages of the chat. We send no name or email address with a question. In the docs, the chat stays in your browser tab. In the app, Ask AI keeps up to your last 20 chats in your browser, on that device only.

Ask AI can read your saved layouts, your bin designs and your printer settings, but only when you allow it. In the app, you can also add a photo to a question. Your browser first makes the photo smaller and removes the data that can tell where and when it was taken. The photo goes to Anthropic with that question. When a later question in the same chat is about the photo, your newest photo can go again. When you allow it, Ask AI can also send Anthropic a picture of the 3D preview or of the layout grid, and the picture goes only with the question that your browser took it for. Other data that you share, apart from these pictures, goes with each later question of the same chat. We keep no copy of any of them.

If analytics is enabled, the question and the answer also go to PostHog, so we can check the quality of the answers. What Ask AI gave each tool goes there too, such as a page to read or the changes that it proposes. The server takes the ID of a layout or a design out of each tool input. Your thumbs up or down and a random chat ID go there too. Ask AI can also write a report to us about a problem or a missing feature. You see its text first, and it goes to PostHog only when you click Send report. PostHog gets no photo and no copy of what Ask AI read, but an answer or a tool input can quote it.

With analytics disabled, Ask AI sends no questions, answers, tool inputs, feedback or reports to PostHog. When an answer fails, the server still writes an error log (see Server Error Logs below). The log holds the error message but not your question or the answer.

To limit how many free questions one person can ask in a day, our server counts them. It keeps the counts for two days, under one-way codes: one made from your network address and, if you signed in, one made from your account ID.

### Ask AI Credits (Optional)

Where credits are on sale, you can buy them to ask Ask AI more questions. You pay on the checkout page of [Stripe](https://stripe.com), and the seller is Link, a service of Stripe. Stripe collects your payment details and your contact details under its own privacy policy. We never get your card number. In our Stripe account, we can see the payment and the contact details that you gave.

When you start a payment, our server sends Stripe your account ID and the address of the app page to return to. The account ID is a code without your name or email address. Stripe sends it back with the payment, so that the credits reach your account.

Our server keeps the balance of your account, and a note when your account used its free question on Deep. It also keeps a record of each payment: Stripe's payment ID, your account ID, the number of credits and the part that was refunded. The record holds no name and no email address. When you delete your account, we take the account ID out of these records. Stripe keeps its own records of the payment.

A thumbs down on an answer that used credits can give them back. For this, our server keeps the random ID of the answer and its number of credits with your balance for one day. It deletes them the next time you use Ask AI after that. It also counts how many times a month you got credits back, under a one-way code made from your account ID. It deletes that count 32 days after the last time. This works with analytics disabled too, and then the thumbs down goes only to our server.

Our server sends PostHog the number of credits in each sale and each refund, without your account ID, name or email address. The analytics setting doesn't affect this, because the notice comes from Stripe, not from your browser. If analytics is enabled, the number of credits that a question used goes to PostHog with that question.

### Tool Photos

When you trace a tool from a photo, your browser traces it on your device first. The photo stays on your device unless you allow our GPU server to trace it too, for one photo or for every scan. You can change your choice in **Settings > Privacy > "Sharper tool outlines."**

When you allow it, your browser makes a copy of the photo without hidden data, such as where and when you took it. It sends that copy to our server on [Modal](https://modal.com), a cloud company based in the United States. Everything in the picture goes, so keep other things out of the frame. The server sends back the outlines and doesn't keep the photo.

If you choose "Always", a photo that Ask AI measures goes to this server too.

**Photos that an AI assistant sends.** An AI assistant that can run commands on your computer can also send a photo file to this server. The setting above doesn't affect this. The file goes as it is, with its hidden data, which can include where and when you took it. The server doesn't use the place or time, and doesn't keep the photo. It sends the assistant a picture of your photo with the outlines on it, so that picture goes to the company that runs the assistant.

**Outlines.** When you scan with your phone for your computer or for an AI assistant, the outlines go through our server. We delete them 10 minutes after the scan opens, or 30 minutes after for an AI assistant's scan.

**Limits.** Like any server, the GPU server gets your network address. To limit how many photos one address can send, we keep a one-way code made from it for about an hour after your last request.

### AI Assistants

You can connect an AI assistant, such as Claude, to our MCP server. Your chat stays with the company that runs the assistant. For each request from the assistant, our server sends PostHog a usage event: the tool name, whether it worked, the time it took, the name of the assistant's software, the AI model when the assistant names it, and the names of the inputs but not their values.

The assistant can also send us a report with the `send_feedback` tool, for example about a missing feature. The assistant writes the report, and its text goes to PostHog. We ask the assistant to leave out personal details, and our server removes the email addresses, phone numbers and network addresses that it finds in the text. A report can still quote your request. The analytics setting doesn't affect these events, because our server can't see that setting.

### Page View Counts

When analytics is enabled, the [docs](/docs) send a page view to PostHog for each page you open. They send nothing else: no clicks, no session recordings and no errors. Each page view records:

- The page address and the page that linked to it
- Approximate location (country, region and city)
- Browser, operating system and device type

The docs use the same anonymous PostHog ID as the app, which is stored in your browser, so your docs page views and app use count as one visitor. When analytics is disabled, the docs send no page views. Self-hosted copies of the docs don't send them.

### Server Error Logs

Our server sends its warning and error logs to [PostHog Logs](https://posthog.com/docs/logs). A log holds the error message and details such as a status code or a design ID. It doesn't hold your account ID, your name or your email address. PostHog keeps these logs for 14 days. The analytics setting doesn't turn them off, because the server can't see that setting. The self-hosted Docker image has no server, so it sends no logs.

### Ko-fi Payments

When someone supports the project on [Ko-fi](https://ko-fi.com), our server sends PostHog the amount, the currency and whether it was a subscription payment. It sends no name, email address or message with it. The analytics setting doesn't affect this, because the payment notice comes from Ko-fi, not from your browser.

### Support Email (Optional)

When you write to support@gridfinitylayouttool.com, Cloudflare forwards your email to PostHog, where we read and answer it. PostHog stores your email address, your name, your message and its attachments. The analytics setting doesn't affect this, because you send the email yourself. When you ask Link about a payment for credits, Link can send your question to the same address.

When you write to legal@gridfinitylayouttool.com, Cloudflare forwards your email to our Google inbox, where we read and answer it. It doesn't go to PostHog.

### Layout Data

**Local storage:** Your layouts are stored locally in your browser. This data never leaves your device unless you explicitly share a layout or sign in for sync.

**Shared layouts:** When you create a shareable link, your layout data is uploaded to [Vercel Blob Storage](https://vercel.com/docs/storage/vercel-blob). Shared layouts include:

- Your drawer configuration (dimensions, grid settings)
- Bin positions, sizes, labels, and notes
- Categories and colors you've created

Shared layouts are accessible to anyone with the link. You can delete a shared layout at any time.

### Real-time Collaboration

When you use the collaboration feature, your presence data (cursor position and display name) is shared with other participants via [Liveblocks](https://liveblocks.io). The display name is the author name you set in library settings, or an auto-generated guest name if you haven't set one. This data is only transmitted while you're actively collaborating and is not stored permanently.

### Sign-in and Multi-Device Sync (Optional)

The app is fully usable without an account. If you choose to sign in (for cloud sync or to publish to the community showcase), we use Google or GitHub as the identity provider and collect:

- A **stable account identifier** issued by the provider (so we can recognize you on return visits without storing a password)
- Your **email address** (must be verified by the provider)
- Your **display name** (shown as your account label in-app)

We do **not** receive or store your password, contacts, calendar, files, or any other data from your Google or GitHub account. The only OAuth scopes requested are:

- **Google:** `openid`, `profile`, `email`
- **GitHub:** `read:user`, `user:email`

We use this information solely to:

- Identify your account so we can return your synced layouts and bin designs to you on any device
- Display your name in the in-app account UI
- Associate designs you publish, likes you give, and reports you submit with your account

We use your email for product emails only if you turn them on (see Product Emails below). We do not share your account information with third parties, except the service providers listed in Third-Party Services.

### Product Emails (Optional)

If you sign in, you can turn on **Settings > Account > Emails > "Send me tips and product news."** It is off by default. Product emails need analytics to be enabled, because PostHog sends them.

When you turn product emails on, the app adds these details to your analytics profile in PostHog:

- Your email address
- Your display name
- That you opted in

PostHog then links the analytics from this browser to your email address. We use this link to send emails at a useful time, for example print tips after your first export, and to stop emails that do not apply to you. PostHog records when an email is delivered, opened or clicked.

Emails come in separate topics: product updates, collaboration activity, community and inspiration, tips and guides, and research and feedback. Each email has a link to a preferences page, where you can stop one topic or all of them.

To stop product emails everywhere at once, use the link in any email. The setting, the analytics switch and signing out act on one browser only: the app removes your email address and name from the analytics profile of that browser in PostHog. If you turned product emails on in more than one browser, turn them off in each one, or use the link in an email. When you delete your account, every browser is signed out, and each one removes your email address and name the next time you open the app there.

#### Synced layouts and designs

When you're signed in, layouts and bin designs you create are uploaded to our [Vercel Blob](https://vercel.com/docs/storage/vercel-blob) storage under per-account paths that aren't listed publicly. Reads and writes go through our authenticated server endpoints, which check your session cookie before returning data. Clients don't access blob URLs directly. Per-account limits currently apply: up to 100 layouts and 100 bin designs, with each layout up to 500 KB, each design up to 100 KB, and 10 MB total per kind.

#### Authentication cookies

| Cookie                                        | Purpose                    | Lifetime   |
| --------------------------------------------- | -------------------------- | ---------- |
| `__Host-gflt_session` (`gflt_session` in dev) | Opaque session token       | 1 year     |
| `gflt_oauth_state`, `gflt_oauth_verifier`     | CSRF / PKCE during sign-in | 10 minutes |

Your sign-in ends 30 days after your last visit, or when you sign out. After that, the session cookie can stay in your browser, but it no longer gives access to your account.

All of these cookies are `HttpOnly` and `SameSite=Lax`, and `Secure` over HTTPS. We do not set advertising or cross-site tracking cookies.

#### Deleting your account

You can delete your account at any time from **Settings > Account > Delete account**. This irreversibly:

1. Signs you out on every device
2. Deletes every synced layout and bin design from our servers
3. Removes your published designs from the community showcase
4. Removes your likes from published designs
5. Deletes reports you've submitted
6. Deletes your Ask AI credits, and takes your account ID out of the record of each payment
7. Deletes your account profile from our servers

Local data in your browser is unaffected: your locally-stored layouts remain on your device.

### Published Designs (Optional)

If you sign in and publish a bin design to the community showcase, the following becomes public:

- The design itself (its editable configuration)
- The name you give it and any description you add
- Preview images and a 3D preview model
- The public display name you choose when publishing

Published designs are visible to anyone, can be indexed by search engines, and can be downloaded and remixed by others under the CC BY 4.0 license described in our [Terms of Service](/terms).

You can unpublish a design at any time from the app, which removes it from the showcase. Copies and remixes others already made are not recalled.

#### Write it for me

Where it is available, **Write it for me** in the publish form asks [Anthropic](https://www.anthropic.com) to write a draft of the description. Each click sends the design's size, its features, the optional "What does it hold?" text and your app language to Anthropic, which runs the Claude model that writes the draft. We send no name or email address with it. We keep no copy of what was sent or of the draft. The server keeps only a daily cost counter, and for one hour a count of the drafts asked for from a one-way code made from your network address, so that one person cannot use up the day's drafts.

#### Reporting a design

Signed-in users can report a published design, whether or not they have published anything themselves. If you report a design, we record the report (its reason and any note you add) with your account so we can review the design and prevent duplicate reports.

## Data We Don't Collect

- Card or bank details (Stripe takes them when you buy Ask AI credits)
- Precise location (a photo file that an AI assistant sends can hold it, but we don't use or keep it)
- Contacts, calendar, files, or anything outside the OAuth scopes listed above
- Cookies for advertising or tracking across sites
- Personal information (name, email) **unless you sign in for cloud sync, publish to the community showcase, turn on product emails, or write to us**

## Third-Party Services

| Service    | Purpose                                                                 | Privacy Policy                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostHog    | Analytics, server error logs, product emails & support email            | [posthog.com/privacy](https://posthog.com/privacy)                                                                                                                     |
| Anthropic  | Ask AI answers and Write it for me drafts                               | [anthropic.com/legal/privacy](https://www.anthropic.com/legal/privacy)                                                                                                 |
| Stripe     | Payments for Ask AI credits (only if you buy them)                      | [stripe.com/privacy](https://stripe.com/privacy)                                                                                                                       |
| Modal      | Tracing tool photos (only if you allow it or an AI assistant sends one) | [modal.com/legal/privacy-policy](https://modal.com/legal/privacy-policy)                                                                                               |
| Vercel     | Hosting & storage                                                       | [vercel.com/legal/privacy-policy](https://vercel.com/legal/privacy-policy)                                                                                             |
| Cloudflare | Forwarding of email to us                                               | [cloudflare.com/privacypolicy](https://www.cloudflare.com/privacypolicy/)                                                                                              |
| Liveblocks | Real-time collaboration                                                 | [liveblocks.io/privacy](https://liveblocks.io/privacy)                                                                                                                 |
| Google     | Sign-in (only if you sign in) & our legal inbox                         | [policies.google.com/privacy](https://policies.google.com/privacy)                                                                                                     |
| GitHub     | Sign-in for sync and publishing (only if you sign in)                   | [docs.github.com/site-policy/privacy-policies/github-general-privacy-statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) |

## Your Rights

You can:

- **Opt out of analytics** in Settings > Privacy
- **Keep tool photos on your device** by choosing "Never" for "Sharper tool outlines" in Settings > Privacy, and by not adding one to an Ask AI question or asking an AI assistant to send one
- **Stop product emails** from the link in any email, or in Settings > Account
- **Use your browser's privacy setting** (Global Privacy Control or Do Not Track) to disable analytics automatically
- **Delete your shared layouts** using the share modal
- **Unpublish your published designs** from the community showcase at any time
- **Export your synced data**, including your published designs, as a downloadable archive while signed in
- **Sign out** from Settings > Account at any time
- **Delete your account** (including all synced data and your published designs) from Settings > Account > Delete account
- **Clear all local data** by clearing your browser's site data for this domain

## Data Retention

- **Local data:** Stored indefinitely until you clear it
- **Shared layouts:** Stored until you delete them (or we may remove inactive shares after 12 months)
- **Analytics:** Retained by PostHog per their data retention policy
- **Docs page views:** Retained by PostHog per their data retention policy, like the rest of the analytics
- **Server error logs:** 14 days, then PostHog deletes them
- **AI assistant usage events and reports:** Retained by PostHog per their data retention policy
- **Ask AI questions, shared data and photos:** We keep no copy. Anthropic retains them per its policy, and PostHog retains the questions, answers and tool inputs per its policy if analytics is enabled
- **Ask AI credits:** We keep the balance until you delete your account. We keep the record of each payment, so that it counts only once. After you delete your account, the record no longer names it
- **Tool photos:** We keep no copy. Outlines sent between devices are deleted 10 minutes after the scan opens, or 30 minutes for an AI assistant's scan
- **Product email address:** Kept in PostHog for each browser where you turned product emails on, until you turn them off, turn analytics off or sign out in that browser. After you delete your account, each browser removes it the next time you open the app there
- **Support emails:** Kept in PostHog until we delete them. To have yours deleted, write to support@gridfinitylayouttool.com
- **Emails to our legal address:** Kept in our Google inbox until we delete them. To have yours deleted, write to legal@gridfinitylayouttool.com
- **Account sign-in:** Ends 30 days after your last visit, and at the latest 1 year after you signed in
- **Account session cookies:** 1 year from sign-in
- **Account profile (name, email, provider account ID):** 1 year, refreshed on every sign-in. Profiles for accounts that don't sign in for a year are automatically deleted
- **Synced layouts and designs:** Retained until you delete them, or until you delete your account
- **Published designs:** Retained in the showcase until you unpublish them, delete your account, or we remove them under our [Terms of Service](/terms)
- **Design reports:** Retained until you delete your account

## Children's Privacy

This app is not directed at children under 13. We don't knowingly collect data from children.

## Changes to This Policy

We may update this policy occasionally. Significant changes will be noted in our [GitHub releases](https://github.com/andymai/gridfinity-layout-tool/releases).

## Contact

Questions about your data or this policy? Write to legal@gridfinitylayouttool.com. For anything else, open an issue on our [GitHub repository](https://github.com/andymai/gridfinity-layout-tool/issues).

---

[CTA: Back to the app](/)
