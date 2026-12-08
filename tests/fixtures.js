export const AI_POST = `Here's the thing nobody tells you about hiring.

It's not about the résumé — it's about the mindset.

Last quarter, I spearheaded a robust, seamless onboarding program. The result? Retention up 40%.

The lesson is simple:

Curious. Humble. Relentless.

🚀 Leverage your people.
✅ Empower your managers.
💡 Unlock real growth.

Let that sink in.

Agree? 👇

#leadership #hiring #growth #culture`;

export const AI_POST_2 = `Unpopular opinion: most AI pilots fail for one reason.

It's not the model. It's the data.

In today's fast-paced world, teams rush to leverage cutting-edge tools without a robust foundation.

The fix is simple:

→ Clean your data
→ Define clear outcomes
→ Empower your people

Fluent, specific, wrong. That's what a model trained on messy data gives you.

What's your take? 👇`;

export const HUMAN_POST =
  "Spent most of Tuesday chasing a flaky integration test that only failed on CI. Turned out the " +
  "container's clock was a few seconds behind the database, so token expiry checks tripped randomly. We pinned NTP in " +
  "the image and it's been green for three days now, though I'm not fully convinced. If anyone has seen something " +
  "similar with Postgres in Docker on ARM runners I'd love to compare notes, mostly because I still don't understand why " +
  "it only happened after 4pm.";

export const HUMAN_POST_2 =
  "Finally finished migrating our billing service off the old cron box. Took three weeks instead of one, mostly " +
  "because nobody remembered that a script on that machine also emailed invoices to two legacy customers. Found it by " +
  "accident when one of them called. Lesson for me: grep the crontab before you trust the architecture diagram.";
