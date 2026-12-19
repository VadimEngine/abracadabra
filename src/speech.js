// Thin wrapper around the Web Speech API that works around the ways mobile
// browsers (Chrome on Android especially) let speech synthesis get stuck
// until the browser is restarted:
//
//  - speak() called straight after cancel() is often silently dropped, so
//    the new utterance is queued a moment after the cancel instead.
//  - An utterance that gets garbage-collected mid-speech never reports that
//    it finished and can wedge the queue, so a reference is held here.
//  - The engine can be left "paused", or with a queue that never drains,
//    after the page was in the background; it is reset when the page returns
//    and whenever an utterance fails to start.

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window
  ? window.speechSynthesis
  : null;

// Gap between cancel() and the next speak() so the cancel can settle.
const AFTER_CANCEL_MS = 60;
// If an utterance has not started speaking by then, assume the engine is stuck.
const START_TIMEOUT_MS = 2500;

let current = null;       // the live utterance, held so it is not collected
let speakTimer = null;
let watchdogTimer = null;

function clearTimers() {
  clearTimeout(speakTimer);
  clearTimeout(watchdogTimer);
  speakTimer = null;
  watchdogTimer = null;
}

function start(text, voice, isRetry) {
  const utterance = new SpeechSynthesisUtterance(text);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang; // Android ignores .voice but respects .lang
  }
  current = utterance;

  const settle = () => {
    if (current !== utterance) return;
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  };
  utterance.onstart = settle;
  utterance.onend = () => { settle(); if (current === utterance) current = null; };
  utterance.onerror = () => { settle(); if (current === utterance) current = null; };

  // Never started: flush the engine and try once more.
  watchdogTimer = setTimeout(() => {
    if (current !== utterance) return;
    synth.cancel();
    current = null;
    if (!isRetry) startSoon(text, voice, true);
  }, START_TIMEOUT_MS);

  synth.resume(); // no-op unless the engine was left paused
  synth.speak(utterance);
}

// True while a cue is queued or still being spoken.
export function isSpeaking() {
  if (!synth) return false;
  return speakTimer !== null || (current !== null && (synth.speaking || synth.pending));
}

// Starts an utterance a moment after a cancel(). speakTimer is cleared once
// it fires — isSpeaking() reads it, so a stale id would look like a cue that
// is queued forever.
function startSoon(text, voice, isRetry) {
  speakTimer = setTimeout(() => {
    speakTimer = null;
    start(text, voice, isRetry);
  }, AFTER_CANCEL_MS);
}

// Speaks `text`, replacing anything currently being spoken or queued.
export function speak(text, voice) {
  if (!synth) return;
  clearTimers();
  const busy = synth.speaking || synth.pending || current !== null;
  current = null;
  if (busy) {
    synth.cancel();
    startSoon(text, voice, false);
  } else {
    start(text, voice, false);
  }
}

export function cancelSpeech() {
  if (!synth) return;
  clearTimers();
  current = null;
  synth.cancel();
}

// Coming back from the background (screen lock, app switch) is when the
// engine is most often left stuck — clear it so the next cue starts clean.
if (synth && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    clearTimers();
    current = null;
    synth.cancel();
    synth.resume();
  });
}
