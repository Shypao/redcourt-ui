"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPeso } from "../../lib/shuttlecocks";
import { playerLevelClass, type PlayerLevel } from "../../lib/player-levels";

export type CourtPlayer = { playerId: string; playerName: string; playerLevel: PlayerLevel; playerGender?: string };
export type WaitingPlayer = { id: string; name: string; level: PlayerLevel; gender?: string; joinedAt: number; source?: "waiting" | "standby" };
type CourtGame = { id: string; courtId: number; startedAt: number; players: CourtPlayer[] };

const initials = (name: string) => name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();
const waitMinutes = (joinedAt: number) => Math.max(0, Math.floor((Date.now() - joinedAt) / 60_000));

export function CourtLineupModal({ game, waiting, onClose, onSaved }: { game: CourtGame; waiting: WaitingPlayer[]; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [selected, setSelected] = useState<string[]>(game.players.map((player) => player.playerId));
  const [replaceIndex, setReplaceIndex] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const all = useMemo(() => {
    const current = game.players.map((player) => ({ id: player.playerId, name: player.playerName, level: player.playerLevel, gender: player.playerGender, joinedAt: game.startedAt, current: true, source: "current" as const }));
    return [...current, ...waiting.filter((player) => !current.some((entry) => entry.id === player.id)).map((player) => ({ ...player, current: false }))];
  }, [game.players, game.startedAt, waiting]);
  const visible = all.filter((player) => player.name.toLowerCase().includes(search.toLowerCase()));

  function removePlayer(id: string) {
    setSelected((current) => {
      const removedIndex = current.indexOf(id);
      const next = current.filter((item) => item !== id);
      setReplaceIndex(Math.min(Math.max(0, removedIndex), Math.max(0, next.length)));
      return next;
    });
  }
  function choosePlayer(id: string) {
    setSelected((current) => {
      if (current.includes(id)) return current;
      if (replaceIndex < current.length) return current.map((item, index) => index === replaceIndex ? id : item);
      return current.length < 4 ? [...current, id] : current;
    });
  }
  async function save() {
    if (!selected.length) return;
    setBusy(true); setError("");
    const lineup = selected.map((id) => all.find((player) => player.id === id)!).filter(Boolean);
    const response = await fetch("/api/games", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "lineup", gameId: game.id, players: lineup }) });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) { setError(result.error ?? "Could not update the lineup"); return; }
    await onSaved();
  }

  return <div className="player-modal-backdrop"><section className="court-management-modal" role="dialog" aria-modal="true"><div className="player-modal-head"><div><p>Court {game.courtId} · timer stays running</p><h2>Edit players</h2></div><button onClick={onClose}>×</button></div><p className="lineup-help">Select the position you want to change, then choose a player from the Waiting Queue or Standby list.</p><div className="lineup-slots">{Array.from({ length: 4 }, (_, index) => { const player = all.find((item) => item.id === selected[index]); return <div className={`${player ? playerLevelClass(player.level) : "empty"} ${replaceIndex === index ? "replace-active" : ""}`} key={index} onClick={() => setReplaceIndex(index)}><span>{player ? initials(player.name) : index + 1}</span><strong>{player?.name ?? `Player ${index + 1}`}</strong><button type="button" className="replace-slot-button" onClick={(event) => { event.stopPropagation(); setReplaceIndex(index); }}>{replaceIndex === index ? "Selected position" : "Replace"}</button>{player && <button type="button" onClick={(event) => { event.stopPropagation(); removePlayer(player.id); }}>Remove</button>}</div>; })}</div><label className="modal-search"><span>Waiting Queue &amp; Standby</span><input type="search" placeholder="Search available players…" value={search} onChange={(event) => setSearch(event.target.value)}/></label><div className="lineup-waiting-list">{visible.map((player) => <button className={`${playerLevelClass(player.level)} ${selected.includes(player.id) ? "selected" : ""}`} disabled={selected.includes(player.id)} onClick={() => choosePlayer(player.id)} key={player.id}><i>{initials(player.name)}</i><span><strong>{player.name}</strong><small>Level {player.level} · {player.current ? "Currently playing" : player.source === "standby" ? "Standby player" : `Queue #${waiting.filter((item) => item.source !== "standby").findIndex((item) => item.id === player.id) + 1} · ${waitMinutes(player.joinedAt)} min waiting`}</small></span><b>{selected.includes(player.id) ? "✓" : "Replace"}</b></button>)}</div>{error && <p className="modal-error">{error}</p>}<div className="player-modal-actions"><button className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !selected.length} onClick={save}>{busy ? "Saving…" : "Save lineup"}</button></div></section></div>;
}

type Charge = { id: string; description: string; amountCentavos: number };
type BillingRow = { playerId: string; playerName: string; betAmountCentavos: number; shuttlecockContributionCentavos: number; shuttlecockPayer: boolean; additionalCharges: Charge[]; notes: string; paymentStatus: string; winner: boolean };
const inputPeso = (centavos: number) => String(centavos / 100);
const cents = (value: string) => Math.max(0, Math.round((Number(value) || 0) * 100));

export function BettingModal({ game, onClose }: { game: CourtGame; onClose: () => void }) {
  const [playersAtOpen] = useState(() => game.players);
  const initialRows = () => playersAtOpen.map((player) => ({ playerId: player.playerId, playerName: player.playerName.toUpperCase(), betAmountCentavos: 0, shuttlecockContributionCentavos: 0, shuttlecockPayer: false, additionalCharges: [], notes: "", paymentStatus: "unpaid", winner: false }));
  const [rows, setRows] = useState<BillingRow[]>(initialRows);
  const [shuttleTotal, setShuttleTotal] = useState(0);
  const [payers, setPayers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => { void fetch(`/api/billing?gameId=${game.id}`).then((response) => response.ok ? response.json() : []).then((saved: BillingRow[]) => {
    const defaults = playersAtOpen.map((player) => ({ playerId: player.playerId, playerName: player.playerName.toUpperCase(), betAmountCentavos: 0, shuttlecockContributionCentavos: 0, shuttlecockPayer: false, additionalCharges: [], notes: "", paymentStatus: "unpaid", winner: false }));
    const restored = defaults.map((fallback) => {
      const savedRow = saved.find((row) => row.playerId === fallback.playerId);
      return savedRow ? { ...fallback, ...savedRow, playerName: fallback.playerName, notes: savedRow.notes ?? "", shuttlecockPayer: savedRow.shuttlecockPayer === true || savedRow.shuttlecockContributionCentavos > 0 } : fallback;
    });
    setRows(restored);
    setPayers(restored.filter((row) => row.shuttlecockPayer).map((row) => row.playerId).slice(0, 3));
    setShuttleTotal(restored.reduce((sum, row) => sum + row.shuttlecockContributionCentavos, 0));
    setLoading(false);
  }).catch(() => setLoading(false)); }, [game.id, playersAtOpen]);

  function updateRow(playerId: string, patch: Partial<BillingRow>) { setRows((current) => current.map((row) => row.playerId === playerId ? { ...row, ...patch } : row)); }
  function distribute(total: number, selected = payers) { setShuttleTotal(total); setRows((current) => { const share = selected.length ? Math.floor(total / selected.length) : 0; let remainder = selected.length ? total - share * selected.length : 0; return current.map((row) => ({ ...row, shuttlecockPayer: selected.includes(row.playerId), shuttlecockContributionCentavos: selected.includes(row.playerId) ? share + (remainder-- > 0 ? 1 : 0) : 0 })); }); }
  function togglePayer(id: string) { const next = payers.includes(id) ? payers.filter((item) => item !== id) : payers.length < 3 ? [...payers, id] : payers; setPayers(next); distribute(shuttleTotal, next); }
  function addCharge(playerId: string) { updateRow(playerId, { additionalCharges: [...rows.find((row) => row.playerId === playerId)!.additionalCharges, { id: crypto.randomUUID(), description: "", amountCentavos: 0 }] }); }
  function updateCharge(playerId: string, chargeId: string, patch: Partial<Charge>) { const row = rows.find((item) => item.playerId === playerId)!; updateRow(playerId, { additionalCharges: row.additionalCharges.map((charge) => charge.id === chargeId ? { ...charge, ...patch } : charge) }); }
  function deleteCharge(playerId: string, chargeId: string) { const row = rows.find((item) => item.playerId === playerId)!; updateRow(playerId, { additionalCharges: row.additionalCharges.filter((charge) => charge.id !== chargeId) }); }
  const totals = rows.map((row) => ({ ...row, additionalTotal: row.additionalCharges.reduce((sum, charge) => sum + charge.amountCentavos, 0), total: row.betAmountCentavos + row.shuttlecockContributionCentavos + row.additionalCharges.reduce((sum, charge) => sum + charge.amountCentavos, 0) }));
  function clearBilling() { setPayers([]); setShuttleTotal(0); setRows(initialRows()); setMessage("Billing fields cleared. Save to keep this reset."); }
  async function save() { setBusy(true); setMessage(""); const response = await fetch("/api/billing", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gameId: game.id, rows }) }); const result = await response.json().catch(() => ({})); setBusy(false); setMessage(response.ok ? `Billing saved · ${formatPeso(result.totalDueCentavos)}` : result.error ?? "Could not save billing"); }

  return <div className="player-modal-backdrop"><section className="betting-modal" role="dialog" aria-modal="true" aria-busy={loading}><div className="player-modal-head"><div><p>Court {game.courtId} · editable until game completion</p><h2>Betting &amp; billing</h2></div><button onClick={onClose}>×</button></div>{loading && <p className="billing-message">Loading saved betting values…</p>}<section className="shuttle-split"><label>Total shuttlecock price<input type="number" min="0" step="0.01" value={inputPeso(shuttleTotal)} disabled={loading} onChange={(event) => distribute(cents(event.target.value))}/></label><div><span>Select up to three players to split equally</span>{game.players.map((player) => <button className={payers.includes(player.playerId) ? "selected" : ""} disabled={loading || (!payers.includes(player.playerId) && payers.length >= 3)} onClick={() => togglePayer(player.playerId)} key={player.playerId}>{payers.includes(player.playerId) ? "✓ " : ""}{player.playerName.toUpperCase()}</button>)}</div></section><div className="billing-player-cards">{rows.map((row) => <article key={row.playerId}><header><strong>{row.playerName}</strong></header><div className="billing-fields"><label>Bet amount<input type="number" min="0" step="0.01" value={inputPeso(row.betAmountCentavos)} disabled={loading} onChange={(event) => updateRow(row.playerId, { betAmountCentavos: cents(event.target.value) })}/></label><label>Shuttlecock share<input readOnly value={inputPeso(row.shuttlecockContributionCentavos)}/></label><label>Payment<select value={row.paymentStatus} disabled={loading} onChange={(event) => updateRow(row.playerId, { paymentStatus: event.target.value })}><option value="unpaid">Unpaid</option><option value="partial">Partial</option><option value="paid">Paid</option></select></label></div><div className="charge-editor"><strong>Additional charges</strong>{row.additionalCharges.map((charge) => <div key={charge.id}><input placeholder="Description" value={charge.description} disabled={loading} onChange={(event) => updateCharge(row.playerId, charge.id, { description: event.target.value })}/><input type="number" min="0" step="0.01" placeholder="₱0" value={inputPeso(charge.amountCentavos)} disabled={loading} onChange={(event) => updateCharge(row.playerId, charge.id, { amountCentavos: cents(event.target.value) })}/><button disabled={loading} onClick={() => deleteCharge(row.playerId, charge.id)}>Delete</button></div>)}<button disabled={loading} onClick={() => addCharge(row.playerId)}>+ Add charge</button></div><label className="billing-notes">Notes<textarea value={row.notes} disabled={loading} onChange={(event) => updateRow(row.playerId, { notes: event.target.value })}/></label></article>)}</div><div className="billing-summary-table"><table><thead><tr><th>Player</th><th>Bet</th><th>Shuttlecock</th><th>Charges</th><th>Total</th></tr></thead><tbody>{totals.map((row) => <tr key={row.playerId}><td>{row.playerName}</td><td>{formatPeso(row.betAmountCentavos)}</td><td>{formatPeso(row.shuttlecockContributionCentavos)}</td><td>{formatPeso(row.additionalTotal)}</td><td><strong>{formatPeso(row.total)}</strong></td></tr>)}</tbody><tfoot><tr><td colSpan={4}>Grand total</td><td>{formatPeso(totals.reduce((sum, row) => sum + row.total, 0))}</td></tr></tfoot></table></div>{message && <p className="billing-message">{message}</p>}<div className="player-modal-actions"><button className="secondary" disabled={loading || busy} onClick={clearBilling}>Clear</button><button className="secondary" onClick={onClose}>Close</button><button className="primary" disabled={loading || busy} onClick={save}>{busy ? "Saving…" : "Save betting & billing"}</button></div></section></div>;
}

export function MatchFinishModal({ game, onClose, onFinished }: { game: CourtGame; onClose: () => void; onFinished: (winnerName: string, notes: string) => Promise<void> }) {
  const split = Math.ceil(game.players.length / 2);
  const teams = [game.players.slice(0, split), game.players.slice(split)].filter((team) => team.length);
  const [winner, setWinner] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function finish() {
    if (!winner) { setError("Please select the winning team."); return; }
    setBusy(true); setError("");
    try { await onFinished(winner, notes); }
    catch (finishError) { setError(finishError instanceof Error ? finishError.message : "Could not finish this match."); setBusy(false); }
  }
  return <div className="player-modal-backdrop"><section className="match-finish-modal" role="dialog" aria-modal="true" aria-labelledby="finish-match-title"><div className="player-modal-head"><div><p>Court {game.courtId} · Winner selection</p><h2 id="finish-match-title">Finish Match</h2></div><button onClick={onClose} aria-label="Close finish match modal">×</button></div><fieldset className="winner-team-picker"><legend>Select the winning team</legend>{teams.map((team, index) => { const value = team.map((player) => player.playerName).join(" & "); return <label className={winner === value ? "selected" : ""} key={value}><input type="radio" name="winning-team" value={value} checked={winner === value} onChange={() => setWinner(value)}/><span><strong>Team {index + 1}</strong><small>{team.map((player) => player.playerName).join(" • ")}</small></span><b>{winner === value ? "✓" : ""}</b></label>; })}</fieldset><label className="match-notes-field"><span>Match notes <small>(optional)</small></span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Great match, walkover, injury, friendly match…"/></label>{error && <p className="modal-error">{error}</p>}<div className="player-modal-actions"><button className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !winner} onClick={finish}>{busy ? "Finishing…" : "Finish Match"}</button></div></section></div>;
}
