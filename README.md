# TEACHBACK

TEACHBACK lets a Deaf patient sign their care instructions back in ASL, and flags a wrong dose, a missed warning sign or a wrong follow-up date so the clinician can clear it up.

**Flags are a prompt for a clinician to review, not a medical judgment and not medical advice.** This is a prototype. Do not use it with real patient information.

## The problem, and who it is for

Visit instructions are usually written in English or interpreted in the moment. A Deaf patient can leave without anyone knowing whether the dose, the warning signs or the follow-up date were understood. In teach-back, the patient explains the instructions back. It is a known way to check, but it needs someone who can follow ASL.

TEACHBACK is for Deaf and hard of hearing patients who use ASL, and for the clinicians, nurses and discharge staff who give them instructions.

## Why it isn't a translator

It does not carry a conversation between patient and clinician. The translation is an input to a check: the patient signs back, and the app marks each instruction **matched**, **missing** or **different**, with a plain reason.

## How a visit works

1. The clinician enters medicines, warning signs and a follow-up date, or loads a sample.
2. The patient reads them in large, short English, agrees to be recorded, and signs them back. They never type.
3. Sign-Speak translates the video.
4. TEACHBACK compares the translation with the instructions.
5. The clinician reviews the flags beside the video and translation, and marks them clarified.
6. The visit ends with a short record, which can be printed.

## How Sign-Speak is integrated

All calls are made by the server, in `src/signspeak.js`. The API key never reaches the browser.

| Step | Endpoint |
| --- | --- |
| Upload the video | `POST https://api.sign-speak.com/v1/files` |
| Wait until it is ready | `GET /v1/files/{file_id}` |
| Start the translation | `POST /v1/sign/translations` with model `iris.5.glance` |
| Poll for the result | `GET /v1/sign/translations/{translation_id}` |
| Delete our upload | `DELETE /v1/files/{file_id}` |

- **Where it enters the comparison:** the returned `text` goes to `compare()` in `src/compare.js`. Without it there is nothing to check.
- **Timestamps:** `segments` have `start` and `end` in seconds. Each flag with evidence links to the start of its segment in the video.
- **Confidence:** the API gives one score for the whole video and none per segment. It is shown beside the translation. Below 0.6, a cut-off we chose ourselves, the clinician is warned that any result may be wrong.
- **No hint:** the API accepts a `hint`. We leave it out on purpose, because hinting the expected instructions could hide a real misunderstanding.
- **Nothing picked up:** an empty translation asks the patient to sign again, and does not flag every item as missing.
- Sign-Speak's docs say it keeps results for 30 days.

## How the comparison works

Plain rules, no AI model. It finds medicine names, doses, timing, lengths of treatment, warning signs and dates in both texts. It understands number words, common units and date formats, and which medicine a dose belongs to. A small detail that wasn't mentioned, such as "with food", is noted on a matched item instead of being flagged.

Wording it has no rule for falls back to looking for the same words, and says so. Rules can miss unusual phrasing, so matched items are listed for the clinician too.

## Run it

Needs Node 20.12 or newer.

```bash
npm install
cp .env.example .env   # then put your key in .env
npm start              # http://localhost:3000
npm test
```

| Variable | Use |
| --- | --- |
| `SIGN_SPEAK_API_KEY` | Secret key from client.sign-speak.com. Without it, videos record but are not translated. |
| `PORT` | Default 3000 |
| `DATA_DIR` | Where visits and videos are stored. Default `./data` |
| `RETENTION_HOURS` | Visits and videos are deleted after this. Default 24 |
| `TRANSLATIONS_PER_HOUR` | Limit for the whole server, to protect API credits. Default 60 |

## Deploy it

Use a host that runs one long-lived server, such as Railway, Render or Fly. A `Dockerfile` is included. Set `SIGN_SPEAK_API_KEY` in the host's settings, and mount a disk at `/data` if visits should survive a redeploy. HTTPS is required for the camera. Serverless hosts such as Vercel don't fit, because uploads and polling need a running server and a disk.

## Mocked or unfinished

- **Not yet run on real signing.** On Dec 23, 2026 the hosted app sent a 2-second browser recording (MP4) of a test pattern to the live API. It completed in about 11 seconds with `model` `iris.5.glance`, an empty `text`, `confidence` null and no `segments`, as expected with nobody signing. Filled-in text, timestamps and confidence have only been tested against a local stand-in built from the docs.
- **Mocked examples:** "Try a mocked example" uses translations typed by us and skips Sign-Speak. The screen and the record are labelled as mocked. The comparison is real.
- **Demo clips:** none are included yet. See `demo-clips/README.md`.
- There are no accounts. Anyone with a visit's link can open it. The patient link doesn't show flags.
- Patient instructions are in English text only, not ASL.

## Consent

Every ASL clip used here must be signed by someone who agreed to that use. Clips are only offered when `clips.json` records consent. No clips are included yet, so there is no consent to confirm so far.
