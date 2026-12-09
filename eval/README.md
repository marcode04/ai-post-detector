# Evaluation set

Labelled posts used to measure the detector and tune its weights and thresholds.

```
eval/data/ai/        AI-written posts (committed, see data/ai/SOURCE.md)
eval/data/human/     human posts you are allowed to publish (committed)
eval/private/ai/     git-ignored
eval/private/human/  git-ignored: other people's posts, anything you can't publish
```

One post per `.txt` file. The file name is free-form; something like `2021-anna-k-hiring.txt` helps later.

Run:

```bash
npm install          # once, for the Binoculars models in Node
npm run eval         # report: AUC per signal, accuracy, misclassified posts, suggested weights
npm run eval -- --no-model --verbose
```

Model results are cached in `eval/.cache/` (git-ignored), so reruns are instant.

## Collecting human posts

Human posts must be **certainly human-written**, so:

- Use posts published **before 30 Nov 2022** (ChatGPT's launch). On LinkedIn, open a profile → *Activity → Posts*
  and scroll back, or search a topic and filter by date.
- Mix authors, topics and styles: engineers, recruiters, founders, "LinkedIn influencer" style posts, and also
  plain short updates. Human influencer-style posts are the important hard case: they show whether the detector
  flags style rather than AI.
- Your own pre-2023 posts can go in `data/human/`. Other people's posts go in `private/human/`, because this
  repository is public.
- Aim for at least **30 human and 30 AI posts**. Below 15 per class the script won't suggest weights.

Do not use the "human" examples in `tests/fixtures.js`: they were written by an AI to imitate plain style.
