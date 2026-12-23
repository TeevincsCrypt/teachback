# Demo clips

Put ASL clips here (`.mp4`, `.webm` or `.mov`) with a `clips.json` next to them:

```json
[
  { "file": "wrong-dose.mp4", "title": "Wrong dose", "sample": "antibiotic", "consent": true }
]
```

- `consent` must be `true`, and only when the person signing agreed to this use. Clips without it are not offered.
- `sample` is `antibiotic`, `two-medicines` or `child-fever`. The clip appears on visits made from that sample.
- Restart the server after adding clips.

Dates in the samples move with today's date, so for a clip that signs a follow-up date, set that date by hand
before continuing. Changing a sample hides its clips, so leave `sample` out for those.
