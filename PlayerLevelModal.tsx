"use client";

import { FormEvent, useRef } from "react";
import { PLAYER_LEVEL_DETAILS, PLAYER_LEVELS, type PlayerLevel } from "../../lib/player-levels";

export type PlayerGender = "male" | "female";
export type PlayerDraft = { name: string; contact?: string; level: PlayerLevel | ""; gender?: PlayerGender };

type PlayerLevelModalProps = {
  open: boolean;
  draft: PlayerDraft;
  mode?: "add" | "edit";
  onChange: (draft: PlayerDraft) => void;
  onClose: () => void;
  onSubmit: () => boolean | void | Promise<boolean | void>;
  busy?: boolean;
  message?: string;
  successMessage?: string;
};

export default function PlayerLevelModal({ open, draft, mode = "add", onChange, onClose, onSubmit, busy = false, message = "", successMessage = "" }: PlayerLevelModalProps) {
  const nameInputRef = useRef<HTMLInputElement>(null);
  if (!open) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !draft.name.trim() || !draft.gender || !draft.level) return;
    const added = await onSubmit();
    if (mode === "add" && added === true) {
      window.requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }

  return (
    <div className="player-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      {successMessage && <div className="player-added-toast" role="status"><b aria-hidden="true">✓</b><span><strong>Player successfully added</strong><small>{successMessage}</small></span></div>}
      <section className="player-level-modal" role="dialog" aria-modal="true" aria-labelledby="player-level-title">
        <div className="player-modal-head">
          <div><p>Player profile</p><h2 id="player-level-title">{mode === "edit" ? "Edit player" : "Add Player"}</h2></div>
          <button type="button" onClick={onClose} aria-label="Close player modal">×</button>
        </div>
        <form onSubmit={(event) => void submit(event)}>
          {message && <p className={`player-modal-message ${/already exists/i.test(message) ? "warning" : "error"}`} role="alert">{/already exists/i.test(message) && <b aria-hidden="true">!</b>}<span>{message}</span></p>}
          <label className="player-modal-field">
            <span>Player Name *</span>
            <input ref={nameInputRef} autoFocus required value={draft.name} disabled={busy} onChange={(event) => onChange({ ...draft, name: event.target.value.toUpperCase() })} placeholder="Enter full name" />
            {!draft.name.trim() && <small className="player-field-error">Please enter the player&apos;s name.</small>}
          </label>
          <fieldset className="player-gender-picker" role="radiogroup" aria-label="Gender">
            <legend>Gender *</legend>
            <p>Select Male or Female so doubles matching can group the player correctly.</p>
            <div>
              <button type="button" role="radio" disabled={busy} className={draft.gender === "male" ? "selected" : ""} aria-checked={draft.gender === "male"} onClick={() => onChange({ ...draft, gender: "male" })}><span aria-hidden="true">♂</span><strong>Male</strong></button>
              <button type="button" role="radio" disabled={busy} className={draft.gender === "female" ? "selected" : ""} aria-checked={draft.gender === "female"} onClick={() => onChange({ ...draft, gender: "female" })}><span aria-hidden="true">♀</span><strong>Female</strong></button>
            </div>
            {!draft.gender && <small className="player-field-error">Please select a gender.</small>}
          </fieldset>
          <fieldset className="player-level-picker">
            <legend>Player Level *</legend>
            <p>Choose skill level. The player card color will follow this level everywhere.</p>
            <div>
              {PLAYER_LEVELS.map((level) => (
                <button
                  type="button"
                  disabled={busy}
                  className={`level-option level-${level.toLowerCase()} ${draft.level === level ? "selected" : ""}`}
                  aria-pressed={draft.level === level}
                  onClick={() => onChange({ ...draft, level })}
                  key={level}
                >
                  <strong>{level}</strong>
                  <span>{PLAYER_LEVEL_DETAILS[level].label}</span>
                  <small>{PLAYER_LEVEL_DETAILS[level].color}</small>
                </button>
              ))}
            </div>
            {!draft.level && <small className="player-field-error">Please select a player level.</small>}
          </fieldset>
          <div className="player-modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" className="primary" aria-disabled={busy} disabled={!draft.name.trim() || !draft.gender || !draft.level}>{busy ? "Saving…" : mode === "edit" ? "Save Changes" : "Add Player"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
