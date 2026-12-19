import { useState } from 'react';
import './ExerciseSelector.css';
import ExercisePreviewModal from './ExercisePreviewModal';
import { ExerciseThumb } from './ExerciseMedia';

function Stepper({ label, value, unit, onDecrement, onIncrement }) {
  return (
    <div className="stepper-row">
      <span className="stepper-label">{label}</span>
      <div className="stepper-control">
        <button className="stepper-btn" onClick={onDecrement}>−</button>
        <span className="stepper-value">{value}{unit}</span>
        <button className="stepper-btn" onClick={onIncrement}>+</button>
      </div>
    </div>
  );
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function ExerciseSelector({
  exercises,
  selectedIds,
  onToggle,
  onSelectAll,
  onDeselectAll,
  intervalTime,
  breakTime,
  onIntervalTimeChange,
  onBreakTimeChange,
  rounds,
  onRoundsChange,
  restEnabled,
  onRestEnabledChange,
  restEvery,
  onRestEveryChange,
  restTime,
  onRestTimeChange,
  allEquipment,
  enabledEquipment,
  onToggleEquipment,
  onGenerate,
  onAddToList,
  lists,
}) {
  const [previewIndex, setPreviewIndex] = useState(null);
  const [timerOpen, setTimerOpen] = useState(false);
  const [exercisesOpen, setExercisesOpen] = useState(true);

  // Only show exercises whose required equipment is currently enabled
  const visibleExercises = exercises.filter(e =>
    e.equipment.every(eq => enabledEquipment.has(eq))
  );

  const selectedVisibleCount = visibleExercises.filter(e => selectedIds.has(e.id)).length;
  const willGenerate = Math.min(rounds, selectedVisibleCount);

  return (
    <div className="setup-tab">
      {/* Timer settings */}
      <div className="setup-card timer-settings-card">
        <button
          className={`card-collapse-btn${timerOpen ? ' open' : ''}`}
          onClick={() => setTimerOpen(o => !o)}
          aria-expanded={timerOpen}
        >
          <span className="card-title">Timer</span>
          <span className="timer-summary">
            <span className="timer-pill work">{intervalTime}s exercise</span>
            <span className="timer-pill break">{breakTime}s break</span>
            {restEnabled && (
              <span className="timer-pill rest">{restTime}s rest / {restEvery}</span>
            )}
          </span>
          <svg className="card-chevron" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M4.5 6.75l4.5 4.5 4.5-4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <div className={`collapse-body${timerOpen ? ' open' : ''}`} inert={!timerOpen}>
          <div className="collapse-inner">
            <Stepper
              label="Exercise"
              value={intervalTime}
              unit="s"
              onDecrement={() => onIntervalTimeChange(t => clamp(t - 5, 5, 300))}
              onIncrement={() => onIntervalTimeChange(t => clamp(t + 5, 5, 300))}
            />
            <Stepper
              label="Break"
              value={breakTime}
              unit="s"
              onDecrement={() => onBreakTimeChange(t => clamp(t - 5, 5, 300))}
              onIncrement={() => onBreakTimeChange(t => clamp(t + 5, 5, 300))}
            />

            <button
              className="toggle-row"
              onClick={() => onRestEnabledChange(!restEnabled)}
              role="switch"
              aria-checked={restEnabled}
            >
              <span className="stepper-label">Rest intervals</span>
              <span className={`toggle ${restEnabled ? 'on' : ''}`}>
                <span className="toggle-knob" />
              </span>
            </button>

            {restEnabled && (
              <>
                <Stepper
                  label="Rest every"
                  value={restEvery}
                  unit=" rds"
                  onDecrement={() => onRestEveryChange(r => clamp(r - 1, 2, 10))}
                  onIncrement={() => onRestEveryChange(r => clamp(r + 1, 2, 10))}
                />
                <Stepper
                  label="Rest time"
                  value={restTime}
                  unit="s"
                  onDecrement={() => onRestTimeChange(t => clamp(t - 5, 10, 300))}
                  onIncrement={() => onRestTimeChange(t => clamp(t + 5, 10, 300))}
                />
              </>
            )}
          </div>
        </div>
      </div>

      {/* Exercise list */}
      <div className={`setup-card exercises-card${exercisesOpen ? ' open' : ''}`}>
        {/* A div, not a button: it contains the All / None buttons */}
        <div
          className={`card-collapse-btn${exercisesOpen ? ' open' : ''}`}
          role="button"
          tabIndex={0}
          aria-expanded={exercisesOpen}
          onClick={() => setExercisesOpen(o => !o)}
          onKeyDown={e => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setExercisesOpen(o => !o);
            }
          }}
        >
          <span className="card-title exercises-title">
            Exercises
            <span className="count-badge">{selectedVisibleCount} / {visibleExercises.length}</span>
          </span>
          <div className="select-btns" onClick={e => e.stopPropagation()} inert={!exercisesOpen}>
            <button className="select-btn" onClick={onSelectAll}>All</button>
            <button className="select-btn" onClick={onDeselectAll}>None</button>
          </div>
          <svg className="card-chevron" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M4.5 6.75l4.5 4.5 4.5-4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        <div className="exercises-body" inert={!exercisesOpen}>

        {/* Equipment chips */}
        {allEquipment.length > 0 && (
          <div className="equip-section">
            <span className="equip-section-label">Equipment</span>
            <div className="equip-options">
              {allEquipment.map(eq => (
                <button
                  key={eq}
                  className={`equip-chip${enabledEquipment.has(eq) ? ' on' : ''}`}
                  onClick={() => onToggleEquipment(eq)}
                  aria-pressed={enabledEquipment.has(eq)}
                >
                  {eq}
                </button>
              ))}
            </div>
          </div>
        )}

        <Stepper
          label="Rounds"
          value={rounds}
          unit=""
          onDecrement={() => onRoundsChange(r => clamp(r - 1, 1, exercises.length))}
          onIncrement={() => onRoundsChange(r => clamp(r + 1, 1, exercises.length))}
        />

        <ul className="exercise-checklist">
          {visibleExercises.map((ex, index) => {
            const checked = selectedIds.has(ex.id);
            return (
              <li
                key={ex.id}
                className={`check-item ${checked ? 'checked' : ''}`}
                onClick={() => onToggle(ex.id)}
                role="checkbox"
                aria-checked={checked}
              >
                <div className={`checkbox ${checked ? 'checked' : ''}`}>
                  {checked && <span className="check-mark">✓</span>}
                </div>
                <span className="check-label">{ex.name}</span>
                {ex.equipment.map(eq => (
                  <span key={eq} className="equip-tag">{eq}</span>
                ))}
                {ex.twoPhase && <span className="two-phase-tag">2-Phase</span>}
                <ExerciseThumb
                  exercise={ex}
                  className="exercise-thumb"
                  onClick={e => { e.stopPropagation(); setPreviewIndex(index); }}
                />
              </li>
            );
          })}
        </ul>
        </div>
      </div>

      <button
        className="generate-btn"
        onClick={onGenerate}
        disabled={selectedVisibleCount === 0}
      >
        {selectedVisibleCount === 0
          ? 'Select at least one exercise'
          : `Shuffle Workout · ${willGenerate} exercise${willGenerate === 1 ? '' : 's'}`}
      </button>

      {/* Preview modal */}
      {previewIndex !== null && (
        <ExercisePreviewModal
          items={visibleExercises}
          index={previewIndex}
          onIndexChange={setPreviewIndex}
          onClose={() => setPreviewIndex(null)}
          selectedIds={selectedIds}
          onToggleSelected={onToggle}
          lists={lists}
          onAddToList={onAddToList}
        />
      )}
    </div>
  );
}

export default ExerciseSelector;
