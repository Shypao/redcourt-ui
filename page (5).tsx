"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import AppNav from "../../components/AppNav";
import PlayerLevelModal, { type PlayerDraft } from "../../components/PlayerLevelModal";
import PlayerBillingModal, { type BillingSummary } from "../../components/PlayerBillingModal";
import { formatPeso } from "../../../lib/shuttlecocks";

type Profile = { id:string; name:string; level:"A"|"B"|"C"|"D"|"E"; gender:"male"|"female"; createdAt:number; queueStatus:string; standbyStatus:string; currentCourt:number|null; lastMatchPlayed:number|null; gamesPlayed:number; wins:number; losses:number; winRate:number; hoursPlayed:number; revenueCentavos:number; shuttlecockExpensesCentavos:number; bettingCentavos:number; manualChargesCentavos:number; totalContributionsCentavos:number; totalBillCentavos:number; totalPaymentsCentavos:number; outstandingBalanceCentavos:number; rankings:{overall:number;games:number;winRate:number;revenue:number}; charts:{wins:number;losses:number} };
const emptyBilling: BillingSummary = { totalBillCentavos:0,totalPaymentsCentavos:0,outstandingBalanceCentavos:0,remainingBalanceCentavos:0,courtFeesCentavos:0,shuttlecockChargesCentavos:0,bettingChargesCentavos:0,additionalChargesCentavos:0,manualChargesCentavos:0 };

export default function PlayerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [billing, setBilling] = useState<BillingSummary>(emptyBilling);
  const [billingOpen, setBillingOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<PlayerDraft>({ name:"",level:"C" });
  const [message, setMessage] = useState("");
  const [savingPlayer, setSavingPlayer] = useState(false);
  const load = useCallback(async () => { const [profileResponse, billingResponse] = await Promise.all([fetch(`/api/player-profile?id=${encodeURIComponent(id)}`), fetch(`/api/player-billing?playerId=${encodeURIComponent(id)}`)]); if (profileResponse.ok) { const next = await profileResponse.json() as Profile; setProfile(next); setEditDraft({ name:next.name, level:next.level, gender:next.gender }); } if (billingResponse.ok) setBilling((await billingResponse.json()).summary); }, [id]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const updateBilling = useCallback((summary: BillingSummary) => setBilling(summary), []);
  async function savePlayer() { if (savingPlayer) return; setSavingPlayer(true); const response = await fetch("/api/players", { method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ id, ...editDraft }) }); const result = await response.json().catch(() => ({})); setSavingPlayer(false); if (!response.ok) { setMessage(result.error || "Could not update this player."); return; } setEditing(false); setMessage("Player profile updated."); await load(); }
  if (!profile) return <main className="v2-shell"><AppNav/><div className="v2-content"><div className="v2-loading">Loading player profile…</div></div></main>;
  const stats = [["Games Played",profile.gamesPlayed],["Wins",profile.wins],["Losses",profile.losses],["Win Rate",`${profile.winRate}%`],["Hours Played",profile.hoursPlayed],["Revenue Generated",formatPeso(profile.revenueCentavos)],["Shuttlecock Expenses",formatPeso(billing.shuttlecockChargesCentavos)],["Betting Summary",formatPeso(billing.bettingChargesCentavos)],["Total Contributions",formatPeso(profile.totalContributionsCentavos)]];
  const billingRows = [["Total Bill",billing.totalBillCentavos],["Outstanding Balance",billing.outstandingBalanceCentavos],["Total Payments",billing.totalPaymentsCentavos],["Remaining Balance",billing.remainingBalanceCentavos],["Shuttlecock Charges",billing.shuttlecockChargesCentavos],["Court Fees",billing.courtFeesCentavos],["Betting Charges",billing.bettingChargesCentavos],["Additional Charges",billing.additionalChargesCentavos],["Manual Charges",billing.manualChargesCentavos]] as const;
  return <main className="v2-shell"><AppNav/><div className="v2-content">
    <header className="v2-profile-head"><div><Link href="/players">← Player list</Link><h1>{profile.name}</h1><p><b className={`v2-level level-${profile.level.toLowerCase()}`}>Level {profile.level}</b> · {profile.gender === "female" ? "Female" : "Male"} · Joined {new Date(profile.createdAt).toLocaleDateString("en-PH")}</p></div><div className="profile-head-actions"><button className="v2-secondary" onClick={() => setEditing(true)}>Edit Player</button><button className="v2-primary" onClick={() => setBillingOpen(true)}>View Bill</button></div></header>
    {message && <div className="v2-success-toast">✓ {message}</div>}
    <section className="v2-info-grid"><article><span>Queue Status</span><strong>{profile.queueStatus}</strong></article><article><span>Standby Status</span><strong>{profile.currentCourt ? `Court ${profile.currentCourt}` : profile.standbyStatus}</strong></article><article><span>Last Match Played</span><strong>{profile.lastMatchPlayed ? new Date(profile.lastMatchPlayed).toLocaleDateString("en-PH") : "No matches yet"}</strong></article><article><span>Gender</span><strong>{profile.gender === "female" ? "Female" : "Male"}</strong></article></section>
    <section className="v2-stat-grid">{stats.map(([label,value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    <section className="v2-rank-grid">{[["🥇 Overall",profile.rankings.overall],["🏸 Games",profile.rankings.games],["⭐ Win Rate",profile.rankings.winRate],["💰 Revenue",profile.rankings.revenue]].map(([label,rank]) => <article key={label}><span>{label} Rank</span><strong>{rank ? `#${rank}` : "—"}</strong></article>)}</section>
    <section className="v2-card profile-billing-card"><div className="v2-section-head"><div><p>Today&apos;s billing</p><h2>Current-day account</h2></div><button className="v2-primary" onClick={() => setBillingOpen(true)}>View Bill</button></div><p className="v2-help">This account resets at End of day. Previous bills stay saved in History and Reports.</p><div className="profile-billing-grid">{billingRows.map(([label,value]) => <article key={label}><span>{label}</span><strong>{formatPeso(value)}</strong></article>)}</div></section>
    <section className="v2-card"><div className="v2-section-head"><div><p>Today&apos;s performance</p><h2>Wins and losses</h2></div><span>Resets at End of day</span></div><div className="v2-winbar"><b style={{width:`${profile.winRate}%`}}/><span>{profile.wins} wins · {profile.losses} losses</span></div></section>
  </div>{editing && <PlayerLevelModal open mode="edit" draft={editDraft} busy={savingPlayer} onChange={setEditDraft} onClose={() => setEditing(false)} onSubmit={savePlayer}/>} {billingOpen && <PlayerBillingModal playerId={id} onClose={() => setBillingOpen(false)} onChanged={updateBilling}/>}</main>;
}
