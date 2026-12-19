import { useEffect, useRef } from 'react';
import exercises from '../data/exercises.json';

const byId = new Map(exercises.map(e => [e.id, e]));

// Resolves an exercise to its media URLs. Looks the exercise up by id rather
// than trusting the object passed in, because saved workout lists hold copies
// of exercise objects in localStorage that can predate the current data shape.
export function getMedia(exercise) {
  const source = byId.get(exercise.id) ?? exercise;
  // BASE_URL is the path the app is served from and ends with a slash
  const base = `${import.meta.env.BASE_URL}media/${source.media}`;
  return {
    poster: `${base}.jpg`,
    video: source.still ? null : `${base}.mp4`,
  };
}

// Small static thumbnail (first frame). Lists show dozens of these at once,
// so they must not animate — that was what made the old GIFs stall and smear.
export function ExerciseThumb({ exercise, className, onClick }) {
  return (
    <img
      src={getMedia(exercise).poster}
      alt={exercise.name}
      className={className}
      loading="lazy"
      decoding="async"
      draggable={false}
      onClick={onClick}
    />
  );
}

// The looping exercise animation: a muted inline video with the first frame as
// its poster, or a plain image for exercises that only have a still.
function ExerciseMedia({ exercise, className }) {
  const { poster, video } = getMedia(exercise);
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    // React sets `muted` too late for some browsers' autoplay check, so set
    // it directly and start playback ourselves whenever the source changes.
    el.muted = true;
    const playing = el.play();
    if (playing) playing.catch(() => { /* autoplay blocked — poster stays up */ });
  }, [video]);

  if (!video) {
    return <img src={poster} alt={exercise.name} className={className} draggable={false} />;
  }

  return (
    <video
      ref={videoRef}
      src={video}
      poster={poster}
      className={className}
      aria-label={exercise.name}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
    />
  );
}

export default ExerciseMedia;
