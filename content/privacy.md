---
title: Privacy Policy
description: Privacy Policy for Gridfinity Layout Tool. Layouts stay in your browser by default; sign-in is optional. Learn what we collect and how it's used.
keywords: privacy policy, data collection, analytics, gridfinity layout tool
schema: Article
lastmod: 2027-01-02
---

# Privacy Policy

**Last updated:** January 2027

Gridfinity Layout Tool is a free, open-source web application. Andy Aragon maintains it, and Collective Context, LLC, a California limited liability company, operates it. In this policy, "we", "us" and "our" mean Collective Context, LLC. This policy explains what data we collect and how we use it.

## Summary

- We collect **anonymous analytics** to improve the app (you can opt out)
- When analytics is on, the **docs** count page views in PostHog with the same ID as the app
- Our server sends its **error logs** to PostHog, without your account ID
- When you connect an **AI assistant**, our server counts its requests in PostHog, and the assistant can send us a written report about a problem or a missing feature
- When you buy an **AI Pass**, you pay on Stripe's page. We keep the end of your AI Pass, your AI allowance and a record of the payment, and we never get your card number
- Your **tool photos** are traced on your device. Where Trace with AI is available, a photo goes through our server to Anthropic only after you allow it, and we keep no copy. To count the free traces, we keep a count under a one-way code made from your network address
- When you support the project on **Ko-fi**, our server keeps a one-way code made from your email address, not the address. Under it, we keep your bin on the supporters wall and what your gift gives in the app. Our server sends PostHog the amount, currency and whether it was a subscription payment, without your name, email or message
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

### AI Pass (Optional)

Where the AI Pass is on sale, you can buy one for a number of days, to use Trace with AI and Ask AI more. You pay on the checkout page of [Stripe](https://stripe.com). Stripe is the seller of record, through its Managed Payments service, and the receipt can show it as Link. Stripe collects your payment details and your contact details under its own privacy policy. We never get your card number. In our Stripe account, we can see the payment and the contact details that you gave.

When you start a payment, our server sends Stripe your account ID, the number of days that you chose, the address of the app page to return to and, when Google or GitHub verified it, the email address of your sign-in. Stripe shows that address on the payment page and uses it for the receipt that Stripe sends. The account ID is a code that holds no name and no email address. Stripe sends it back with the payment, so that the days reach your account.

With your account, our server keeps the end of your AI Pass, your AI allowance, and the number of payments for an AI Pass that the account made. It also keeps a record of each payment: Stripe's payment ID, your account ID, the time that the payment bought, the part that was refunded and what the payment still gives after that. The record holds no amount of money, no name and no email address. When you delete your account, we delete what we keep with it, and we take the account ID out of these records. Stripe keeps its own records of the payment.

Our server sends PostHog the number of days in each sale and each refund, without your account ID, name or email address. The analytics setting doesn't affect this, because the notice comes from Stripe, not from your browser.

**Email about your pass.** When your payment for an AI Pass arrives, we send one email to the address of your sign-in, if Google or GitHub verified it. It says how many days the payment added and about when the pass ends. PostHog sends it for us, so our server gives PostHog your email address, your account ID and the text of the email. PostHog records whether the email was sent, delivered, returned or opened, but not what you click. This email is about your purchase, so the product emails setting and the analytics setting don't affect it.

**Credits from before.** We no longer sell Ask AI credits. If your account still has some, our server keeps the balance, and a note when the account used its free question on Deep. The record of a credits payment holds Stripe's payment ID, your account ID, the number of credits and the part that was refunded. A thumbs down on an answer that used credits can give them back. For this, our server keeps the random ID of the answer and its number of credits with your balance for one day. It deletes them the next time you use Ask AI after that. It also counts how many times a month you got credits back, under a one-way code made from your account ID. It deletes that count 32 days after the last time. This works with analytics disabled too, and then the thumbs down goes only to our server. Our server sends PostHog the number of credits in each refund, without your account ID, name or email address. If analytics is enabled, the number of credits that a question used goes to PostHog with that question.

### Tool Photos

When you trace a tool from a photo, your browser traces it on your device. The photo stays on your device.

Where it is available, **Trace with AI** asks an AI model to outline the tools instead. In a scan, it runs only when you click it. It asks you before each photo, until you choose "Do not ask". You can change your choice in **Settings > Privacy > "Trace with AI."** For a trace, your browser makes a smaller copy of the photo without hidden data, such as where and when you took it. The copy goes through our server to [Anthropic](https://www.anthropic.com), a company based in the United States that makes the Claude models. Everything in the picture goes, so keep other things out of the frame. Our server sends back the outlines and keeps no copy of the photo. To limit how many free traces one person can ask for, our server counts them under a one-way code made from your network address. It deletes that count 90 days after the last trace from the address. If you signed in, it also keeps the count with your account, until you delete the account. If analytics is enabled, our server sends PostHog a record of the trace: the AI model, the size of the request and the answer in tokens, the time and the cost, the credits used, whether it worked, the number of tools found and whether a ruler was read. The record holds no photo and no outlines.

If you choose "Do not ask", Ask AI also uses this trace for a photo that you sent with a question, without a click. That photo already went to Anthropic with your question.

**Photos that you give an AI assistant.** When you give a photo to an AI assistant that you connected, the photo goes to the company that runs the assistant, not to us. The assistant can draw the outlines itself and send only those outlines to our server.

**Outlines.** When you scan with your phone for your computer or for an AI assistant, the outlines go through our server. We delete them 10 minutes after the scan opens, or 30 minutes after for an AI assistant's scan.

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

When someone supports the project on [Ko-fi](https://ko-fi.com), Ko-fi sends our server a notice of the payment. The notice has the name and the email address that the person gave Ko-fi, the amount, the currency and the message.

**What we keep.** Our server doesn't keep the email address. It makes a one-way code from the address and a secret value, the donor ID, and it keeps these things under that code:

- The bin on the [supporters wall](/supporters): the name if the person made it public on Ko-fi, the date of the first payment, and the message if the name is public. The wall is public
- The number of payments from that donor ID
- For 7 days, a one-way code made from Ko-fi's ID of the notice, so that a notice that comes again counts once

It also adds the amount to a total for each currency. The total isn't tied to a person.

**What a gift gives in the app.** Where the AI Pass is on sale, a gift in US dollars gives an AI Pass for a number of days or an amount of AI allowance, which is about half of a payment, up to a maximum. Our server keeps what the gift gives under the donor ID, with the time of the payment and a one-way code made from Ko-fi's ID of the payment. It keeps this for up to 365 days, until an account signs in with the same email address, verified by Google or GitHub, or until we link the address to an account at the supporter's request. Then it goes to that account, and our server keeps a record of the payment like the record of a Stripe payment: the code of the payment, the account ID, and the days or the allowance that it gave. The days tell only a range for the amount. The allowance of a smaller gift or of a membership payment is worked out from the amount, so it tells about how much the payment was, up to that maximum. Above the maximum, it tells only that the payment was at least that large. What waits for a sign-in isn't tied to an account, so the deletion of an account doesn't remove it.

**How we know your account.** When you sign in, our server makes the same one-way codes from the email addresses that Google or GitHub verified for you. It keeps the codes with your account profile, and it doesn't keep the other addresses. When a code matches a donor ID, your account gets the gift, you can change the name and the message on your bin, and your published designs can show a supporter badge, which you can turn off.

**When you pay with another email address.** You can ask us to link the email address that you use on Ko-fi to your account. Our server then keeps the donor ID of that address with your account ID, and not the address, and what your payments from it give goes to your account. The link doesn't change the supporters wall or your badge. It ends when you ask us to remove it, or when you delete your account.

**Analytics.** For each payment, our server sends PostHog the exact amount, the currency, whether it was a subscription payment and whether it was the first one of a subscription. It sends no name, email address, message or donor ID with it, so the event isn't tied to a person. Where the AI Pass is on sale, a second event says what the gift gives: days or allowance, the number of days, whether it was a monthly payment, and whether it reached an account at once. That event has no amount and no ID. For a gift in another currency, which gives nothing by itself, an event has the currency, a range for the amount and whether it was a monthly payment. The analytics setting doesn't affect these events, because the payment notice comes from Ko-fi, not from your browser.

### Supporters Wall (Optional)

A maker who bought an AI Pass in the app has no bin on the [supporters wall](/supporters) until they add a name there. The name and an optional message are then public on the wall, with the date. Our server keeps them under a one-way code made from your account ID. You can change them, and an empty name takes the bin off the wall.

### Support Email (Optional)

When you write to support@gridfinitylayouttool.com, Cloudflare forwards your email to PostHog, where we read and answer it. PostHog stores your email address, your name, your message and its attachments. The analytics setting doesn't affect this, because you send the email yourself. When you ask Link about a payment for an AI Pass or credits, Link can send your question to the same address.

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
- Match a Ko-fi gift to your account, through one-way codes made from your verified email addresses (see Ko-fi Payments)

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
6. Deletes your AI Pass, your AI allowance, your Ask AI credits and the count of your free traces, and takes your account ID out of the record of each payment
7. Removes your supporter badge, the link between your account and a Ko-fi bin or a Ko-fi email address, and a bin that you added to the supporters wall yourself
8. Deletes your account profile from our servers

A bin that a Ko-fi payment made stays on the supporters wall, with its name and message, because we keep it under the donor ID and not under your account. To take the name off, empty it on the wall before you delete your account. A Ko-fi gift that still waits for a sign-in also stays, for up to 365 days after the payment.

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

- Card or bank details (Stripe takes them when you buy an AI Pass)
- Precise location
- Contacts, calendar, files, or anything outside the OAuth scopes listed above
- Cookies for advertising or tracking across sites
- Personal information (name, email) **unless you sign in for cloud sync, publish to the community showcase, turn on product emails, support the project on Ko-fi with a public name, add your name to the supporters wall, or write to us**

## Third-Party Services

| Service    | Purpose                                                      | Privacy Policy                                                                                                                                                         |
| ---------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostHog    | Analytics, server error logs, emails to you & support emails | [posthog.com/privacy](https://posthog.com/privacy)                                                                                                                     |
| Anthropic  | Ask AI answers, Write it for me drafts and Trace with AI     | [anthropic.com/legal/privacy](https://www.anthropic.com/legal/privacy)                                                                                                 |
| Stripe     | Payments for an AI Pass (only if you buy one)                | [stripe.com/privacy](https://stripe.com/privacy)                                                                                                                       |
| Ko-fi      | Gifts to the project (only if you give there)                | [more.ko-fi.com/privacy](https://more.ko-fi.com/privacy)                                                                                                               |
| Vercel     | Hosting & storage                                            | [vercel.com/legal/privacy-policy](https://vercel.com/legal/privacy-policy)                                                                                             |
| Cloudflare | Forwarding of email to us                                    | [cloudflare.com/privacypolicy](https://www.cloudflare.com/privacypolicy/)                                                                                              |
| Liveblocks | Real-time collaboration                                      | [liveblocks.io/privacy](https://liveblocks.io/privacy)                                                                                                                 |
| Google     | Sign-in (only if you sign in) & our legal inbox              | [policies.google.com/privacy](https://policies.google.com/privacy)                                                                                                     |
| GitHub     | Sign-in for sync and publishing (only if you sign in)        | [docs.github.com/site-policy/privacy-policies/github-general-privacy-statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) |

## Your Rights

You can:

- **Opt out of analytics** in Settings > Privacy
- **Keep tool photos on your device** by not using Trace with AI, and by not adding one to an Ask AI question or giving one to an AI assistant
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
- **AI Pass, AI allowance and Ask AI credits:** We keep them until you delete your account. We keep the record of each payment, so that it counts only once. After you delete your account, the record no longer names it
- **Free trace counts:** 90 days after the last trace from a network address. With an account, until you delete the account
- **Ko-fi:** We keep a bin on the supporters wall and the number of payments under a donor ID until we remove them. What a gift gives waits for a sign-in for up to 365 days after the payment
- **Supporters wall name that you added:** Until you empty it or delete your account
- **Tool photos:** We keep no copy. Anthropic retains a photo that Trace with AI sent per its policy. Outlines sent between devices are deleted 10 minutes after the scan opens, or 30 minutes for an AI assistant's scan
- **Product email address:** Kept in PostHog for each browser where you turned product emails on, until you turn them off, turn analytics off or sign out in that browser. After you delete your account, each browser removes it the next time you open the app there
- **AI Pass email:** PostHog keeps your email address, your account ID and the delivery record until we delete them. To have yours deleted, write to support@gridfinitylayouttool.com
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
