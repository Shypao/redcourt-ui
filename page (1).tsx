"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppNav from "../components/AppNav";
import PlayerLevelModal, { type PlayerDraft } from "../components/PlayerLevelModal";
import { playerLevelClass } from "../../lib/player-levels";

type QueuePlayer = { id: string; name: string; level: string; gender: string; joinedAt: number; priority: boolean };
type Desk = { courts: { id: number; number: number; status: string; game: { startedAt: number; players: { playerName: string }[] } | null }[]; reservations: unknown[]; completedGames: unknown[] };
const emptyPlayer: PlayerDraft = { name: "", level: "" };

export default function FrontDeskPage() {
  const [queue, setQueue] = useState<QueuePlayer[]>([]);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [draft, setDraft] = useState<PlayerDraft>(emptyPlayer);
  const [modalOpen, setModalOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [playerAddedMessage, setPlayerAddedMessage] = useState("");
  const [addingPlayer, setAddingPlayer] = useState(false);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const [queueResponse, deskResponse] = await Promise.all([fetch("/api/queue"), fetch("/api/front-desk")]);
    if (queueResponse.ok) setQueue((await queueResponse.json()).queue);
    if (deskResponse.ok) setDesk(await deskResponse.json());
  }, []);

  useEffect(() => { const initial = window.setTimeout(() => void load(), 0); const timer = window.setInterval(() => void load(), 5000); return () => { window.clearTimeout(initial); window.clearInterval(timer); }; }, [load]);
  useEffect(() => { const initial = setTimeout(() => setNow(Date.now()), 0); const timer = setInterval(() => setNow(Date.now()), 60_000); return () => { clearTimeout(initial); clearInterval(timer); }; }, []);

  async function addPlayer() {
    if (addingPlayer || !draft.name.trim() || !draft.gender || !draft.level) return false;
    setMessage("");
    setPlayerAddedMessage("");
    setAddingPlayer(true);
    let response: Response;
    try {
      response = await fetch("/api/players", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: draft.name, gender: draft.gender, level: draft.level, addToQueue: true }) });
    } catch {
      setMessage("Could not add this player. Please try again.");
      setAddingPlayer(false);
      return false;
    }
    const result = await response.json().catch(() => ({}));
    setAddingPlayer(false);
    if (!response.ok) { setMessage(result.error || "Could not add this player."); return false; }
    setMessage(`${draft.name} was added to the Waiting Queue. You can add another player.`);
    const addedMessage = `${draft.name} is now in the Waiting Queue.`;
    setPlayerAddedMessage(addedMessage);
    window.setTimeout(() => setPlayerAddedMessage((current) => current === addedMessage ? "" : current), 2800);
    setDraft(emptyPlayer);
    await load();
    return true;
  }

  return <main className="v2-shell"><AppNav/><div className="v2-content">
    <header className="v2-page-head"><div><p>Front desk</p><h1>Walk-in registration</h1><span>Add a new walk-in, then manage their place in the live queue.</span></div><Link className="v2-secondary" href="/reservations">Manage reservations</Link></header>
    {message && <div className="v2-success-toast" role="status">✓ {message}</div>}
    <section className="v2-desk-summary"><article><span>Waiting now</span><strong>{queue.length}</strong></article><article><span>Courts available</span><strong>{desk?.courts.filter((court) => court.status === "available").length ?? "—"}</strong></article><article><span>Matches live</span><strong>{desk?.courts.filter((court) => court.status === "playing").length ?? "—"}</strong></article><article><span>Reservations today</span><strong>{desk?.reservations.length ?? "—"}</strong></article></section>
    <div className="v2-two-col desk-registration"><section className="v2-card v2-registration-launch"><div><p>New walk-in</p><h2>Register a player</h2><span>Name, gender, and skill level are all you need.</span></div><button className="v2-primary v2-add-player" onClick={() => { setMessage(""); setPlayerAddedMessage(""); setModalOpen(true); }}>➕ Add Player</button></section>
      <section className="v2-card"><div className="v2-section-head"><div><p>Live check-in list</p><h2>Waiting queue</h2></div><Link href="/#queue">Manage queue →</Link></div><div className="v2-waiting-list">{queue.slice(0, 12).map((player, index) => <article className={playerLevelClass(player.level)} key={player.id}><b>{index + 1}</b><span><strong>{player.name}</strong><small>Level {player.level} · {player.gender}</small></span><time>{Math.max(0, Math.floor((now - player.joinedAt) / 60_000))} min</time></article>)}{!queue.length && <div className="v2-empty">No players are waiting. Add the first walk-in.</div>}</div><p className="v2-help"><Link href="/">Manage or finish in Queue</Link></p></section>
    </div>
  </div><PlayerLevelModal open={modalOpen} draft={draft} busy={addingPlayer} message={playerAddedMessage ? "" : message} successMessage={playerAddedMessage} onChange={setDraft} onClose={() => setModalOpen(false)} onSubmit={addPlayer}/></main>;
}
