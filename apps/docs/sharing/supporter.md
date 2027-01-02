---
title: Free AI and the AI Pass
description: 'What Trace with AI and Ask AI give for free, what an AI Pass gives, how to get one in the app or on Ko-fi, and how the AI allowance works.'
questions:
  - 'How many AI traces and Ask AI questions are free each day?'
  - 'I gave $21 on Ko-fi. How do I get my AI Pass days in the app?'
  - 'I have an AI Pass and used all of my AI. When does more come?'
sources:
  - src/shared/supporter/
  - src/features/supporters/components/SupporterPanel/
  - src/shared/scanReview/components/ServerTraceStatus/
  - src/features/ask-ai/components/AskAiEffortPicker/
  - api/_lib/credits/economy.ts
  - api/_lib/credits/kofiRewards.ts
  - api/_lib/credits/stripe.ts
  - api/_lib/photoTrace/freeTraces.ts
  - api/_lib/docsAsk/dayLimits.ts
  - api/supporters/me.ts
---

# Free AI and the AI Pass

The Layout Tool is free, and so are its exports. Two features use an AI model that costs money for each use: [Trace with AI](../cutouts/photo-trace#trace-with-ai) and [Ask AI](../getting-started/ask-ai). The project pays for a free amount of both for everyone. An AI Pass is one payment for some days, and it gives more.

## What is free

You don't need an account for the free amounts.

| Feature                                                      | Free amount                                   |
| ------------------------------------------------------------ | --------------------------------------------- |
| Trace with AI                                                | 3 traces to start, then 1 trace a day         |
| Ask AI on <Ui k="askAi.effort.standard" />                   | 5 questions a day                             |
| Ask AI on <Ui k="askAi.effort.quick" />                      | Free up to its own daily limit                |
| Ask AI on <Ui k="askAi.effort.deep" />                       | Not free. <Ui k="askAi.supporter.deepOnly" /> |
| The trace on your device, and all the other parts of the app | Free                                          |

- A day starts at midnight UTC. The app shows the time in your time zone when a free trace or a free question is back.
- The daily trace starts on the day after you used the last of the 3 starting traces.
- After the 5 questions on <Ui k="askAi.effort.standard" />, <Ui k="askAi.effort.quick" /> answers.
- A trace that fails before the AI starts doesn't count. A trace where the AI ran and found no tool, or failed after it started, doesn't count either, up to 3 times a day for each network. After that, it counts.
- While you are signed out, all makers on your network share one count. With an account you have your own, up to a limit for each network. An account gets no second set of starting traces on a network that used its 3.
- All free questions together run on one monthly budget. [Limits](../getting-started/ask-ai#limits) explains what happens when a day's share is used up.

## What an AI Pass gives

- **An AI allowance** for Trace with AI and Ask AI, on top of the free amounts. A new AI Pass starts with enough for about 40 traces or 20 questions. Each day adds enough for about 7 traces or 4 questions.
- **<Ui k="askAi.effort.deep" /> in Ask AI**, for big changes and the hardest questions.
- **A bin on the supporters wall** with your name, if you want one. See [Add your name to the supporters wall](#add-your-name-to-the-supporters-wall).

For a trace and for a question on <Ui k="askAi.effort.standard" />, your free amount is used first, and the allowance pays after it. On <Ui k="askAi.effort.standard" />, the allowance pays before Ask AI goes on with <Ui k="askAi.effort.quick" />. <Ui k="askAi.effort.deep" /> has no free amount, so the allowance pays for each question on it.

## Get an AI Pass in the app

You buy an AI Pass for 7, 30 or 90 days. It is one payment, and it doesn't renew.

1. Open the sheet <Ui k="supporter.sheet.title" />. Its button shows in three places:
   - in the Trace with AI band below a scanned photo, when your free traces are used
   - in Ask AI, in the <Ui k="askAi.effort.label" /> menu when you pick <Ui k="askAi.effort.deep" />, and where Ask AI tells you that your free questions are used
   - in the account menu at the bottom of the side panel, when you are signed in
2. Under <Ui k="supporter.sheet.choices" />, pick the number of days. The 30 days have the mark <Ui k="supporter.sheet.usual" />. The button at the bottom shows the days and the price, for example **Get 30 days for $21**.
3. If you aren't signed in, click <Ui k="auth.signInWithGoogle" /> or <Ui k="auth.signInWithGithub" />. The sign-in opens in a new tab, and your choice stays as it is. You need an account because the AI Pass belongs to it.
4. Click the button with the price. The payment page of Stripe opens in a new tab. Stripe adds sales tax or VAT where it applies. The page usually shows the email address of your account, when Google or GitHub verified it, and Stripe uses that address for the receipt that it sends. If the page shows no address, type one.
5. Pay, then go back to the tab where you were. When the payment arrives, the sheet thanks you and says until what date your AI Pass runs. A trace or a question that waited for the payment starts by itself.

The account menu at the bottom of the side panel then shows **AI Pass until** and the date. Your AI Pass works on each device where you sign in.

When Google or GitHub verified the email address of your account, the server also sends you an email. It says how many days the payment added and about when your AI Pass ends. If it doesn't arrive, your days are still in the account menu. The receipt is a separate email from Stripe.

To add days later, open the sheet again. Its title is then <Ui k="supporter.sheet.titleMore" />. The new days start after the days that you still have, and the allowance is full again.

If you cancel on the payment page, nothing is charged.

## Get an AI Pass with a gift on Ko-fi

A gift on [Ko-fi](https://ko-fi.com/andyaragon) also gives you an AI Pass. The app reads the amount of a gift in US dollars.

| On Ko-fi                         | In the app                                                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A gift of one time, $7 or more   | An AI Pass for 7 days                                                                                                            |
| A gift of one time, $21 or more  | An AI Pass for 30 days                                                                                                           |
| A gift of one time, $42 or more  | An AI Pass for 90 days                                                                                                           |
| A smaller gift of one time       | About half of the gift as AI allowance. Your AI Pass has no end date, and it works while enough allowance is left for one AI use |
| A monthly membership, any amount | An AI Pass while it runs, and about half of each payment is added to your AI allowance                                           |

Days from a gift work like days that you buy in the app, with the same allowance. The allowance from a smaller gift or a membership doesn't refill by itself, and an account can hold only a set amount of it. What a smaller gift adds has no end date. What a membership adds works while your AI Pass runs.

To get it in the app, sign in with the email address that you used on Ko-fi. It must be an address that Google or GitHub verified for you. The gift waits for that sign-in for up to 365 days. The app then thanks you, and the account menu shows your AI Pass.

- **You used another email address, or another currency.** The app reads only gifts in US dollars, and it can't match another address by itself. Reply to your Ko-fi receipt, and the days or the allowance are added by hand. If you give in US dollars from another address, you can also ask to have that address linked to your account. Your later payments then arrive by themselves.
- **The app says "<Ui k="supporter.kofi.signInAgain" />"** Do that. The new sign-in confirms your email address with Google or GitHub, and the gift arrives.

Each Ko-fi supporter also gets a bin on the supporters wall, with the name from Ko-fi unless you gave in private.

## How the allowance works

The allowance isn't a number of traces or questions. Each trace and each answer takes what it cost. A photo with many tools takes more than a photo with one tool. A question that needs many steps takes more than a short one, and <Ui k="askAi.effort.deep" /> takes more than <Ui k="askAi.effort.standard" />. So the numbers above are estimates. A trace or an answer that fails takes only what its AI work cost.

- The allowance of bought days refills a little all the time, and it never holds more than it had at the start.
- It works while those days run. When they end, what is left of it ends too. What a smaller gift or a membership added has its own rule, as [the Ko-fi section](#get-an-ai-pass-with-a-gift-on-ko-fi) says.
- The app shows no meter. When you have used most of the allowance, one line says about how many traces or questions are left for now.
- The paid AI of all makers together has a daily limit. At that limit, your allowance waits until the next day, and the free amounts still work.

## When the allowance runs out

The app says "<Ui k="supporter.usedUp" />" While days that you bought, or got for a gift, still run, it also says the time when more comes. The allowance from a smaller gift or a membership doesn't refill, so the app shows no time for it. Until there is more, the app works as it does for everyone:

- This device still traces each photo, and your free trace of the day works.
- Ask AI answers your free questions on <Ui k="askAi.effort.standard" />, and then on <Ui k="askAi.effort.quick" />.
- When too little is left for <Ui k="askAi.effort.deep" />, Ask AI answers on the best level that fits. A line under the answer says so, and when <Ui k="askAi.effort.deep" /> is back.
- When the allowance ends in the middle of a long question, Ask AI stops there and keeps its work so far.

A new payment for days fills the allowance again. A new gift on Ko-fi adds to it.

## Refunds

You pay on Stripe's checkout page. Stripe is the seller through its Managed Payments service, and it handles the refunds. The receipt names the seller, and it can show as Link. Ask [Link support](https://support.link.com/topics/sold-through-link) within 14 days of the payment. A refund takes back the days of that payment, and the part of the allowance that came with it and that you didn't use. After a refund of a part of the price, you keep the same part of the days.

A gift on Ko-fi is a gift, not a purchase, so these refunds don't apply to it. The [terms](https://gridfinitylayouttool.com/terms) have the full rules.

## Credits from before

Ask AI doesn't sell credits any more. If your account still has credits, they stay, and they still pay for a trace and for a question on <Ui k="askAi.effort.standard" /> or <Ui k="askAi.effort.deep" />. The <Ui k="askAi.effort.label" /> menu shows how many you have, and the app shows the price before a question or a trace uses one.

## Add your name to the supporters wall

The [supporters wall](https://gridfinitylayouttool.com/supporters) shows one bin for each supporter. A Supporter who paid in the app has no bin until they add a name.

1. Sign in, and open the supporters wall.
2. Click <Ui k="supporters.panel.joinTitle" /> at the bottom of the page.
3. Type the name under <Ui k="supporters.panel.nameLabel" />, and click <Ui k="supporters.panel.joinButton" />.

To change the name or add a short message later, click <Ui k="supporters.panel.yoursTitle" /> at the bottom of the wall, and then <Ui k="common.save" />.

To remove a bin that you added this way, empty the name field and save. The bin goes off the wall. A bin that came from a Ko-fi gift stays on the wall. With an empty name, it shows as <Ui k="supporters.anonymous" /> and without a message.

## When it goes wrong

### The payment page didn't open

The browser blocked the new tab. The sheet then shows <Ui k="supporter.sheet.payPage" />. Click it to open the page in the same tab.

### You paid, and the sheet still waits

The payment can take a moment to arrive. Keep the sheet open. If it takes longer than usual, the sheet says so, and you can close it. Your AI Pass arrives by itself.

### Your Ko-fi gift didn't arrive

Check that you are signed in with the email address that you used on Ko-fi. With GitHub, the address must be one that GitHub verified for you. If the address is different, reply to your Ko-fi receipt.
