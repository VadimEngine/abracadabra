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
//
// One failure cannot be repaired from a web page: the browser itself losing
// its connection to the phone's text-to-speech service (seen in Firefox for
// Android, which logs "speak failed: not bound to TTS engine" and then
// rejects every utterance, in every tab, until the browser is restarted).
// That state is detected here — utterances erroring out before they start —
// and reported through isSpeechBroken()/subscribeSpeechBroken(), and each cue
// that could not be spoken is replaced by a beep so a workout stays usable.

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

// ── Broken-engine detection ──────────────────────────────────────
// How many utterances in a row must fail to start before the engine is
// reported as broken (one can fail for ordinary reasons).
const FAILURES_UNTIL_BROKEN = 2;
let failures = 0;
let broken = false;
const brokenListeners = new Set();

function setBroken(value) {
  if (broken === value) return;
  broken = value;
  brokenListeners.forEach(listener => listener());
}

// True while the browser is rejecting every utterance (see top of file).
export function isSpeechBroken() {
  return broken;
}

// Calls `listener` whenever isSpeechBroken() changes; returns an unsubscribe.
export function subscribeSpeechBroken(listener) {
  brokenListeners.add(listener);
  return () => brokenListeners.delete(listener);
}

// ── Beep fallback ────────────────────────────────────────────────
let audioContext = null;

function beep(ctx, when, frequency, seconds) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(0.35, when + 0.01);
  gain.gain.setValueAtTime(0.35, when + seconds - 0.03);
  gain.gain.linearRampToValueAtTime(0, when + seconds);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + seconds + 0.02);
}

// Stands in for a cue that could not be spoken: a short tick for the
// countdown numbers, one long tone for "Begin", a double beep for the rest.
function playFallbackTone(text) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    if (!audioContext || audioContext.state === 'closed') audioContext = new AudioContextClass();
    const ctx = audioContext;
    const play = () => {
      const now = ctx.currentTime + 0.02;
      if (/^\d+$/.test(text.trim())) beep(ctx, now, 880, 0.12);
      else if (/^begin/i.test(text)) beep(ctx, now, 1175, 0.45);
      else { beep(ctx, now, 660, 0.14); beep(ctx, now + 0.2, 990, 0.2); }
    };
    if (ctx.state === 'running') play();
    else ctx.resume().then(play, () => {});
  } catch {
    /* no audio available either — nothing more to try */
  }
}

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
  let started = false;

  const settle = () => {
    if (current !== utterance) return;
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  };
  utterance.onstart = () => {
    started = true;
    failures = 0;
    setBroken(false);
    settle();
  };
  utterance.onend = () => { settle(); if (current === utterance) current = null; };
  utterance.onerror = () => {
    // Errors for an utterance we replaced or cancelled ourselves are expected
    if (current !== utterance) return;
    settle();
    current = null;
    if (!started) {
      // Rejected outright: this cue will never be heard, so beep instead
      failures += 1;
      if (failures >= FAILURES_UNTIL_BROKEN) setBroken(true);
      playFallbackTone(text);
    }
  };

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
