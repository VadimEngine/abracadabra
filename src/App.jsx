import { useState, useEffect, useRef, useMemo, useSyncExternalStore } from 'react';
import './App.css';
import ExerciseSelector from './components/ExerciseSelector';
import ExerciseTimer from './components/ExerciseTimer';
import WorkoutLists from './components/WorkoutLists';
import exercises from './data/exercises.json';
import { APP_VERSION } from './version';
import { speak, isSpeechBroken, subscribeSpeechBroken } from './speech';
import { lsGet, lsSet, usePersistedState } from './storage';

const LS_EXCLUDED     = 'abra-excluded';
const LS_VOICE_ON     = 'abra-voice-enabled';
const LS_VOICE_URI    = 'abra-voice-uri';
const LS_EQUIPMENT    = 'abra-equipment';
const LS_INTERVAL     = 'abra-interval';
const LS_BREAK        = 'abra-break';
const LS_ROUNDS       = 'abra-rounds';
const LS_REST_ON      = 'abra-rest-enabled';
const LS_REST_EVERY   = 'abra-rest-every';
const LS_REST_TIME    = 'abra-rest-time';
const LS_LISTS        = 'abra-lists';
const LS_ACTIVE_LIST  = 'abra-active-list';

// Resolves a BCP-47 lang tag (e.g. "fr-FR") to a human-readable name (e.g. "French (France)")
// so voice search can match on language name, not just the raw code.
let langDisplayNames;
try {
  langDisplayNames = new Intl.DisplayNames(['en'], { type: 'language' });
} catch {
  langDisplayNames = null;
}
// Some platforms (Android's TTS engine) report Java-locale-style tags
// ("hi_IN", "bs_BA_#Cyrl") instead of BCP-47 ("hi-IN") — Intl.DisplayNames
// throws on those, so normalize before resolving.
const toBcp47 = (lang) => lang.split('#')[0].replace(/_/g, '-').replace(/-+$/, '');

const langLabelCache = new Map();
const getLangLabel = (lang) => {
  if (langLabelCache.has(lang)) return langLabelCache.get(lang);
  let label = '';
  if (langDisplayNames) {
    try { label = langDisplayNames.of(toBcp47(lang)) || ''; } catch { label = ''; }
  }
  langLabelCache.set(lang, label);
  return label;
};

// Ranks voices by how close their language is to English (United States):
// 0 = en-US (or a en-US-* sub-variant), 1 = any other English, 2 = everything
// else. Ties break in favor of the platform's own flagged default voice.
const englishUSScore = (voice) => {
  const lang = toBcp47(voice.lang || '').toLowerCase();
  if (lang === 'en-us' || lang.startsWith('en-us-')) return 0;
  if (lang === 'en' || lang.startsWith('en-')) return 1;
  return 2;
};

const pickDefaultVoice = (voiceList) => {
  if (voiceList.length === 0) return undefined;
  return [...voiceList].sort((a, b) => {
    const scoreDiff = englishUSScore(a) - englishUSScore(b);
    if (scoreDiff !== 0) return scoreDiff;
    if (a.default !== b.default) return a.default ? -1 : 1;
    return 0;
  })[0];
};

const randomId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const DEFAULT_LIST = { id: 'list-default', name: 'My Workout', exercises: [] };

// All unique equipment types found in the data
const ALL_EQUIPMENT = [...new Set(exercises.flatMap(e => e.equipment))].sort();

// Unbiased Fisher–Yates shuffle (sorting by a random comparator is not uniform)
function shuffled(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const hasLists = (saved) => Array.isArray(saved) && saved.length > 0;

// An exercise is available when every piece of its required equipment is enabled
const isAvailable = (enabledEquipment) => (e) =>
  e.equipment.every(eq => enabledEquipment.has(eq));

function App() {
  const [intervalTime, setIntervalTime] = usePersistedState(LS_INTERVAL,   30);
  const [breakTime,    setBreakTime]    = usePersistedState(LS_BREAK,      10);
  const [rounds,       setRounds]       = usePersistedState(LS_ROUNDS,      5);
  const [restEnabled,  setRestEnabled]  = usePersistedState(LS_REST_ON, false);
  const [restEvery,    setRestEvery]    = usePersistedState(LS_REST_EVERY,  3);
  const [restTime,     setRestTime]     = usePersistedState(LS_REST_TIME,  60);
  // { id, exercises } — a fresh id per started workout remounts the timer,
  // so starting again always begins from the top even with the same exercises.
  const [workout, setWorkout] = useState(null);
  const [activeTab, setActiveTab] = useState('setup');
  const [easterEgg, setEasterEgg] = useState(false);
  const titleTapCountRef = useRef(0);
  const titleTapTimerRef = useRef(null);

  const [workoutLists, setWorkoutLists] = usePersistedState(LS_LISTS, saved =>
    hasLists(saved) ? saved : [DEFAULT_LIST]
  );

  const [activeListId, setActiveListId] = usePersistedState(LS_ACTIVE_LIST, savedId => {
    const savedLists = lsGet(LS_LISTS, null);
    const lists = hasLists(savedLists) ? savedLists : [DEFAULT_LIST];
    return lists.some(l => l.id === savedId) ? savedId : lists[0].id;
  });

  // Persisted: excluded exercises
  const [selectedIds, setSelectedIds] = useState(() => {
    const excluded = new Set(lsGet(LS_EXCLUDED, []));
    return new Set(exercises.filter(e => !excluded.has(e.id)).map(e => e.id));
  });

  // Persisted: equipment filter (default: none enabled)
  const [enabledEquipment, setEnabledEquipment] = useState(() => {
    const saved = lsGet(LS_EQUIPMENT, null);
    return new Set(saved ?? []);
  });

  // Persisted: voice settings
  const [voiceEnabled, setVoiceEnabled] = usePersistedState(LS_VOICE_ON, true);
  const [voices, setVoices] = useState([]);
  // Stored as a raw string (not JSON), so it keeps its own read/write
  const [selectedVoiceURI, setSelectedVoiceURI] = useState(() => {
    try { return localStorage.getItem(LS_VOICE_URI) || ''; } catch { return ''; }
  });

  // Settings panel
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceDropOpen, setVoiceDropOpen] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState('');
  const voicePickerListRef = useRef(null);
  const voiceSearchInputRef = useRef(null);

  // ── Persistence effects ──────────────────────────────────────
  useEffect(() => {
    const excluded = exercises.filter(e => !selectedIds.has(e.id)).map(e => e.id);
    lsSet(LS_EXCLUDED, excluded);
  }, [selectedIds]);

  useEffect(() => {
    lsSet(LS_EQUIPMENT, [...enabledEquipment]);
  }, [enabledEquipment]);

  useEffect(() => {
    if (!selectedVoiceURI) return;
    try { localStorage.setItem(LS_VOICE_URI, selectedVoiceURI); } catch { /* not persisted */ }
  }, [selectedVoiceURI]);

  // Close voice dropdown when settings panel closes
  useEffect(() => {
    if (!settingsOpen) setVoiceDropOpen(false);
  }, [settingsOpen]);

  // Reset search and focus input when dropdown opens; scroll selected voice into view
  useEffect(() => {
    if (!voiceDropOpen) {
      setVoiceSearch('');
      return;
    }
    const id = setTimeout(() => {
      voiceSearchInputRef.current?.focus();
      const selected = voicePickerListRef.current?.querySelector('.voice-picker-item.selected');
      selected?.scrollIntoView({ block: 'nearest' });
    }, 0);
    return () => clearTimeout(id);
  }, [voiceDropOpen]);

  // ── Load TTS voices ──────────────────────────────────────────
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const load = () => {
      const v = window.speechSynthesis.getVoices();
      if (!v.length) return;
      setVoices(v);
      setSelectedVoiceURI(uri => {
        if (uri && v.some(vv => vv.voiceURI === uri)) return uri;
        return pickDefaultVoice(v)?.voiceURI ?? '';
      });
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);

  // True while the browser rejects every spoken cue (see speech.js)
  const speechBroken = useSyncExternalStore(subscribeSpeechBroken, isSpeechBroken);

  // ── Handlers ─────────────────────────────────────────────────
  const testVoice = () => {
    if (!voiceEnabled) return;
    speak(
      'Side Bridge. 3, 2, 1. Begin! Switch sides.',
      voices.find(vv => vv.voiceURI === selectedVoiceURI)
    );
  };

  const toggleExercise = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleEquipment = (eq) => {
    setEnabledEquipment(prev => {
      const next = new Set(prev);
      next.has(eq) ? next.delete(eq) : next.add(eq);
      return next;
    });
  };

  // All/None only affect exercises that are visible (equipment available)
  const selectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      exercises.filter(isAvailable(enabledEquipment)).forEach(e => next.add(e.id));
      return next;
    });
  };

  const deselectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      exercises.filter(isAvailable(enabledEquipment)).forEach(e => next.delete(e.id));
      return next;
    });
  };

  const addToList = (exercise, listId) => {
    setWorkoutLists(prev => prev.map(list =>
      list.id === listId
        ? { ...list, exercises: [...list.exercises, { ...exercise, uid: randomId() }] }
        : list
    ));
  };

  const removeFromList = (listId, uid) => {
    setWorkoutLists(prev => prev.map(list =>
      list.id === listId
        ? { ...list, exercises: list.exercises.filter(e => e.uid !== uid) }
        : list
    ));
  };

  const reorderList = (listId, fromIndex, toIndex) => {
    setWorkoutLists(prev => prev.map(list => {
      if (list.id !== listId) return list;
      const exs = [...list.exercises];
      const [moved] = exs.splice(fromIndex, 1);
      exs.splice(toIndex, 0, moved);
      return { ...list, exercises: exs };
    }));
  };

  const createList = () => {
    const id = randomId();
    const name = `List ${workoutLists.length + 1}`;
    setWorkoutLists(prev => [...prev, { id, name, exercises: [] }]);
    setActiveListId(id);
  };

  const deleteList = (listId) => {
    const remaining = workoutLists.filter(l => l.id !== listId);
    const next = remaining.length > 0
      ? remaining
      : [{ id: randomId(), name: 'My Workout', exercises: [] }];
    setWorkoutLists(next);
    if (!next.some(l => l.id === activeListId)) setActiveListId(next[0].id);
  };

  const renameList = (listId, name) => {
    setWorkoutLists(prev => prev.map(l => l.id === listId ? { ...l, name } : l));
  };

  const startListWorkout = (exs) => {
    if (exs.length === 0) return;
    setWorkout({ id: randomId(), exercises: exs });
    setActiveTab('workout');
  };

  const handleTitleTap = () => {
    titleTapCountRef.current += 1;
    clearTimeout(titleTapTimerRef.current);

    if (titleTapCountRef.current >= 3) {
      setEasterEgg(e => !e);
      titleTapCountRef.current = 0;
      return;
    }

    titleTapTimerRef.current = setTimeout(() => {
      titleTapCountRef.current = 0;
    }, 1000);
  };

  const filteredVoices = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    if (!q) return voices;
    return voices.filter(v =>
      v.name.toLowerCase().includes(q) ||
      v.lang.toLowerCase().includes(q) ||
      getLangLabel(v.lang).toLowerCase().includes(q)
    );
  }, [voices, voiceSearch]);

  const generateWorkout = () => {
    const eligible = exercises.filter(e => selectedIds.has(e.id) && isAvailable(enabledEquipment)(e));
    if (eligible.length === 0) return;
    setWorkout({ id: randomId(), exercises: shuffled(eligible).slice(0, rounds) });
    setActiveTab('workout');
    setSettingsOpen(false);
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1 className={`app-title${easterEgg ? ' easter-egg' : ''}`} onClick={handleTitleTap}>
          Abracadabra
        </h1>
        <button
          className={`hamburger-btn${settingsOpen ? ' open' : ''}`}
          onClick={() => setSettingsOpen(o => !o)}
          aria-label="Settings"
        >
          <span />
          <span />
          <span />
        </button>
      </header>

      {voiceEnabled && speechBroken && (
        <div className="speech-notice" role="status">
          Voice unavailable — your browser lost its speech engine. Beeps are
          used instead; restart the browser to get the voice back.
        </div>
      )}

      {settingsOpen && (
        <>
          <div className="settings-overlay" onClick={() => setSettingsOpen(false)} />
          <div className="settings-panel">
            <h2 className="settings-title">Settings</h2>
            <div className="settings-row">
              <span className="settings-label">Voice cues</span>
              <button
                className={`toggle ${voiceEnabled ? 'on' : ''}`}
                onClick={() => setVoiceEnabled(v => !v)}
                role="switch"
                aria-checked={voiceEnabled}
                aria-label="Voice cues"
              >
                <span className="toggle-knob" />
              </button>
            </div>

            {voiceEnabled && (
              <>
                <div className="settings-divider" />
                <div className="settings-row">
                  <span className="settings-label-sm">Voice</span>
                  <button className="voice-test-btn" onClick={testVoice}>▶ Test</button>
                </div>
                <div className="voice-picker">
                  <button
                    className={`voice-picker-btn${voiceDropOpen ? ' open' : ''}`}
                    onClick={() => setVoiceDropOpen(v => !v)}
                  >
                    <span className="voice-picker-label">
                      {voices.find(v => v.voiceURI === selectedVoiceURI)?.name ?? 'Select voice…'}
                    </span>
                    <svg className="voice-picker-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>
                  {voiceDropOpen && (
                    <div className="voice-picker-dropdown">
                      <input
                        ref={voiceSearchInputRef}
                        type="text"
                        className="voice-search-input"
                        placeholder="Search voices…"
                        value={voiceSearch}
                        onChange={e => setVoiceSearch(e.target.value)}
                        onClick={e => e.stopPropagation()}
                      />
                      <div className="voice-picker-list" ref={voicePickerListRef}>
                        {filteredVoices.length === 0 && (
                          <p className="voice-empty">No voices found</p>
                        )}
                        {filteredVoices.map((v, i) => (
                          <button
                            key={`${v.voiceURI}-${i}`}
                            className={`voice-picker-item${v.voiceURI === selectedVoiceURI ? ' selected' : ''}`}
                            onClick={() => { setSelectedVoiceURI(v.voiceURI); setVoiceDropOpen(false); }}
                          >
                            <span className="voice-name">{v.name}</span>
                            <span className="voice-lang">{getLangLabel(v.lang) || v.lang}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="settings-divider" />
            <div className="settings-version">Version {APP_VERSION}</div>
          </div>
        </>
      )}

      <main className="tab-content">
        {activeTab === 'setup' && (
          <ExerciseSelector
            exercises={exercises}
            selectedIds={selectedIds}
            onToggle={toggleExercise}
            onSelectAll={selectAllVisible}
            onDeselectAll={deselectAllVisible}
            intervalTime={intervalTime}
            breakTime={breakTime}
            onIntervalTimeChange={setIntervalTime}
            onBreakTimeChange={setBreakTime}
            rounds={rounds}
            onRoundsChange={setRounds}
            restEnabled={restEnabled}
            onRestEnabledChange={setRestEnabled}
            restEvery={restEvery}
            onRestEveryChange={setRestEvery}
            restTime={restTime}
            onRestTimeChange={setRestTime}
            allEquipment={ALL_EQUIPMENT}
            enabledEquipment={enabledEquipment}
            onToggleEquipment={toggleEquipment}
            onGenerate={generateWorkout}
            onAddToList={addToList}
            lists={workoutLists}
          />
        )}
        {activeTab === 'lists' && (
          <WorkoutLists
            lists={workoutLists}
            activeListId={activeListId}
            onSelectList={setActiveListId}
            onCreateList={createList}
            onRenameList={renameList}
            onDeleteList={deleteList}
            onRemoveExercise={removeFromList}
            onReorderExercise={reorderList}
            onStartWorkout={startListWorkout}
            selectedIds={selectedIds}
            onToggleSelected={toggleExercise}
            onAddToList={addToList}
          />
        )}
        {workout && (
          <ExerciseTimer
            key={workout.id}
            isActive={activeTab === 'workout'}
            workout={workout.exercises}
            intervalTime={intervalTime}
            breakTime={breakTime}
            restEnabled={restEnabled}
            restEvery={restEvery}
            restTime={restTime}
            voiceEnabled={voiceEnabled}
            voices={voices}
            selectedVoiceURI={selectedVoiceURI}
            easterEgg={easterEgg}
          />
        )}
      </main>

      <nav className="bottom-nav">
        <button
          className={`nav-btn ${activeTab === 'setup' ? 'active' : ''}`}
          onClick={() => setActiveTab('setup')}
        >
          Exercises
        </button>
        <button
          className={`nav-btn ${activeTab === 'lists' ? 'active' : ''}`}
          onClick={() => setActiveTab('lists')}
        >
          Lists
        </button>
        <button
          className={`nav-btn ${activeTab === 'workout' ? 'active' : ''}`}
          onClick={() => setActiveTab('workout')}
          disabled={!workout}
        >
          Workout
        </button>
      </nav>
    </div>
  );
}

export default App;
