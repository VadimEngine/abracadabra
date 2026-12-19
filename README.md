# Abracadabra

A mobile-friendly ab workout timer. Pick from a library of exercises (each with
a GIF demo), then either shuffle a random workout or build and save your own
workout lists. Runs the workout as a configurable interval timer with voice
cues, rest breaks, and a progress dial.

**Live app:** https://vadimengine.github.io/abracadabra/

<p>
  <img src="docs/screenshots/exercises-tab.png" alt="Exercise picker with timer settings" width="45%">
  <img src="docs/screenshots/workout-tab.png" alt="Workout timer with progress dial" width="45%">
</p>

## Development

```
npm install
npm start
```

Built with [Vite](https://vite.dev). `npm start` serves the app at
http://localhost:3000/abracadabra/ (and on your local network, so it can be
opened from a phone). `npm run build` writes the production site to `build/`,
and `npm run deploy` builds and publishes it to GitHub Pages.

## Exercise animations

The original GIF / animated WebP files live in `media-src/` and are not
deployed. The app ships small H.264 videos plus a first-frame thumbnail for
each, generated into `public/media/` (requires ffmpeg on your PATH):

```
npm run media
```

To add an exercise, drop its animation into `media-src/`, run the command
above, and add an entry to `src/data/exercises.json` whose `media` field is
the file name without its extension.

Exercise animations sourced from:

- https://loadmuscle.com/exercises
- https://fitnessprogramer.com/exercise-primary-muscle/abs/
