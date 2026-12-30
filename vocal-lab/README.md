# petal vocal lab

A personal vocal practice studio for the F2–D5 range, built around Ariana Grande's album *petal*.

- **Today**: a daily session with one drill per focus area and a song to study.
- **Voice**: daily range check, live pitch display and keyboard.
- **Drills**: warm-ups, soft and airy tone, pitch, runs, harmony and range, with pitch scoring.
- **Songs**: suggested keys, plus looping, speed and key change for your own audio files.
- **Takes**: recording, A/B comparison and a practice journal.

Everything is stored in the browser (localStorage and IndexedDB). There is no server and no build step.

## Run locally

```
python3 -m http.server 8000
```

Open http://localhost:8000. The microphone needs localhost or https.

## Tests

```
node --test tests/lab.test.mjs
```

## Song data

Song keys, ranges and tempos live in `js/data.js`. Ranges come from Musicnotes sheet music, or from onkey.fm estimates where marked. `big feelings` and `nowhere, nobody` use the recorded key, a half step below the printed sheet music. Tempos come from Hooktheory.
