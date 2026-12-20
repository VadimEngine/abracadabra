// Converts the source animations in media-src/ (GIF, animated WebP, or a
// still PNG/JPG) into what the app actually ships in public/media/:
//
//   <name>.mp4  H.264 video, played muted + looped in place of the GIF
//   <name>.jpg  first frame, used as the list thumbnail and video poster
//
// Still images only get the .jpg. Requires ffmpeg and ffprobe on PATH.
//
//   node scripts/convert-media.js          convert only new/changed sources
//   node scripts/convert-media.js --force  re-encode everything
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC_DIR = path.join(__dirname, '..', 'media-src');
const OUT_DIR = path.join(__dirname, '..', 'public', 'media');
const MAX_SIZE = 480; // longest edge, px
const FPS = 30;       // output frame rate (source frames are repeated to fill it)
const force = process.argv.includes('--force');

function run(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: 'utf8' });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} failed:\n${res.stderr}`);
  return res.stdout;
}

function isAnimated(file) {
  const out = run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-count_packets',
    '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file,
  ]);
  return parseInt(out, 10) > 1;
}

const isFresh = (src, out) =>
  !force && fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs;

// Scale down to MAX_SIZE, then flatten onto white: H.264/JPEG have no alpha
// channel, and transparent GIF pixels would otherwise come out black.
const FLATTEN =
  `[0:v]scale=w='min(${MAX_SIZE},iw)':h='min(${MAX_SIZE},ih)':force_original_aspect_ratio=decrease:flags=lanczos,` +
  'format=rgba,split[fg][tmp];' +
  '[tmp]drawbox=c=white:t=fill:replace=1[bg];' +
  '[bg][fg]overlay=format=auto,' +
  // H.264 with 4:2:0 chroma needs even dimensions
  'pad=ceil(iw/2)*2:ceil(ih/2)*2:color=white';

fs.mkdirSync(OUT_DIR, { recursive: true });

const sources = fs.readdirSync(SRC_DIR).filter(f => /\.(gif|webp|png|jpe?g)$/i.test(f)).sort();
let converted = 0;

for (const file of sources) {
  const src = path.join(SRC_DIR, file);
  const name = path.parse(file).name;
  const poster = path.join(OUT_DIR, `${name}.jpg`);
  const video = path.join(OUT_DIR, `${name}.mp4`);
  const animated = isAnimated(src);

  if (isFresh(src, poster) && (!animated || isFresh(src, video))) continue;

  run('ffmpeg', [
    '-y', '-v', 'error', '-i', src,
    '-filter_complex', FLATTEN, '-frames:v', '1', '-q:v', '4', poster,
  ]);

  if (animated) {
    run('ffmpeg', [
      '-y', '-v', 'error', '-i', src,
      // Constant frame rate: GIF timing is variable (long holds on the main
      // poses, quick frames between them), and H.264 frame reordering then
      // leaves the MP4's last frame with the wrong duration — players held a
      // transition frame for an extra second at every loop.
      '-filter_complex', `${FLATTEN},fps=${FPS},format=yuv420p`,
      '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'veryslow',
      '-crf', '26', '-tune', 'animation',
      '-movflags', '+faststart', '-an', video,
    ]);
  }

  converted += 1;
  console.log(`${animated ? 'video' : 'still'}  ${file}`);
}

console.log(`Converted ${converted} of ${sources.length} source file(s) into ${OUT_DIR}`);
