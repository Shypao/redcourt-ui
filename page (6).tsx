"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatPeso } from "../../lib/shuttlecocks";
import { manilaDateParts, manilaDayRange } from "../../lib/time";

type Player = { id: string; name: string };
type Activity = { id: string; name: string; gender: string; gamesPlayed: number; totalBillCentavos: number };
type BillingRow = { gameId: string; playerId: string; playerName: string; betAmountCentavos: number; shuttlecockContributionCentavos: number; additionalTotalCentavos: number; totalDueCentavos: number; paymentStatus: string; updatedAt: number };
type Report = { range: { start: number; end: number }; totalGames: number; totalRevenueCentavos: number; totalReservations: number; reservationCounts: Record<string, number>; activePlayers: number; playerActivity: Activity[]; shuttlecockUsage: { name: string; games: number }[]; billingSummary: { betCentavos: number; shuttlecockCentavos: number; additionalCentavos: number; totalCentavos: number; pendingCentavos: number }; billingRows: BillingRow[] };
type Game = { id: string; courtId: number; playerNames: string[]; shuttlecockName: string; shuttlecockPriceCentavos: number; billingTotalCentavos: number; costPerPlayerCentavos: number; startedAt: number; endedAt: number };
type PlayerDetail = { id: string; name: string; gamesPlayed: number; totalBillCentavos: number; averageCostPerGameCentavos: number; history: { id: string; endedAt: number; courtId: number; shuttlecockName: string; costCentavos: number }[]; billingHistory: BillingRow[]; periodSummary: { gamesPlayed: number; totalBillCentavos: number; averageCostPerGameCentavos: number } };

const label = (value: string) => value.replace("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const MONTH_NAMES = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "Asia/Manila" }).format(new Date(Date.UTC(2026, index, 1))));

export default function ReportsPage() {
  const [month, setMonth] = useState(0);
  const [year, setYear] = useState(0);
  const [period, setPeriod] = useState<"daily" | "monthly">("monthly");
  const [reservationStatus, setReservationStatus] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [courtId, setCourtId] = useState("");
  const [shuttlecock, setShuttlecock] = useState("");
  const [players, setPlayers] = useState<Player[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [detail, setDetail] = useState<PlayerDetail | null>(null);

  const load = useCallback(async () => {
    if (!month || !year) return;
    const [todayStart, todayEnd] = manilaDayRange();
    const common = period === "daily" ? `from=${todayStart}&to=${todayEnd}` : `year=${year}&month=${month}`;
    const gameParams = `${common}${courtId ? `&courtId=${courtId}` : ""}${shuttlecock ? `&shuttlecock=${encodeURIComponent(shuttlecock)}` : ""}${playerId ? `&player=${encodeURIComponent(players.find((item) => item.id === playerId)?.name ?? "")}` : ""}`;
    const requests: Promise<Response>[] = [fetch(`/api/reports?type=${period}&${common}${playerId ? `&playerId=${playerId}` : ""}${courtId ? `&courtId=${courtId}` : ""}${reservationStatus ? `&status=${reservationStatus}` : ""}`), fetch(`/api/games?${gameParams}`), fetch("/api/players?scope=history&limit=200")];
    if (playerId) requests.push(fetch(`/api/players?id=${playerId}&${common}`));
    const responses = await Promise.all(requests);
    if (responses[0].ok) setReport(await responses[0].json());
    if (responses[1].ok) setGames(await responses[1].json());
    if (responses[2].ok) setPlayers(await responses[2].json());
    if (playerId && responses[3]?.ok) setDetail(await responses[3].json()); else setDetail(null);
  }, [month, year, period, reservationStatus, playerId, courtId, shuttlecock, players]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = manilaDateParts();
      setMonth(current.month);
      setYear(current.year);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => { if (!month || !year) return; const timer = window.setTimeout(load, 0); return () => window.clearTimeout(timer); }, [month, year, period, reservationStatus, playerId, courtId, shuttlecock]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxGames = Math.max(1, ...(report?.playerActivity.map((item) => item.gamesPlayed) ?? [1]));

  function exportBillingExcel() {
    const rows = [["Date", "Player", "Game", "Bet", "Shuttlecock", "Additional", "Total", "Payment"], ...(report?.billingRows ?? []).map((row) => [new Date(row.updatedAt).toLocaleString("en-PH"), row.playerName, row.gameId, row.betAmountCentavos / 100, row.shuttlecockContributionCentavos / 100, row.additionalTotalCentavos / 100, row.totalDueCentavos / 100, row.paymentStatus])];
    const xmlRows = rows.map((row) => `<Row>${row.map((cell) => `<Cell><Data ss:Type="${typeof cell === "number" ? "Number" : "String"}">${String(cell).replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</Data></Cell>`).join("")}</Row>`).join("");
    const blob = new Blob([`<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Billing"><Table>${xmlRows}</Table></Worksheet></Workbook>`], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "redcourt-billing-report.xls"; link.click(); URL.revokeObjectURL(url);
  }

  function exportBillingPdf() {
    const popup = window.open("", "_blank"); if (!popup) return; popup.opener = null;
    const rows = (report?.billingRows ?? []).map((row) => `<tr><td>${row.playerName}</td><td>${row.gameId}</td><td>${formatPeso(row.betAmountCentavos)}</td><td>${formatPeso(row.shuttlecockContributionCentavos)}</td><td>${formatPeso(row.additionalTotalCentavos)}</td><td>${formatPeso(row.totalDueCentavos)}</td><td>${label(row.paymentStatus)}</td></tr>`).join("");
    popup.document.write(`<!doctype html><html><head><title>RedCourt Billing Report</title><style>body{font-family:Arial;padding:24px}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #ddd;padding:7px}th{background:#f5e7ea}</style></head><body><h1>RedCourt Billing Report</h1><p>Total ${formatPeso(report?.billingSummary.totalCentavos ?? 0)} · Pending ${formatPeso(report?.billingSummary.pendingCentavos ?? 0)}</p><table><thead><tr><th>Player</th><th>Game</th><th>Bet</th><th>Shuttlecock</th><th>Additional</th><th>Total</th><th>Payment</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=()=>window.print()<\/script></body></html>`); popup.document.close();
  }

  return <main className="desk-shell reports-shell">
    <header className="desk-topbar"><Link href="/" className="desk-brand"><Image src="/red-court-logo.png" alt="Red Court" width={54} height={54}/><div><strong>RedCourt</strong><span>Reports &amp; Statistics</span></div></Link><nav><Link href="/front-desk">Front Desk</Link><Link href="/history">History</Link><Link href="/">Queue</Link></nav></header>
    <section className="desk-heading"><div><p>Database-driven activity and revenue</p><h1>Reports</h1></div><div className="report-export-actions"><button onClick={exportBillingExcel}>Export Excel</button><button onClick={exportBillingPdf}>Export PDF</button><button className="primary-action" onClick={load}>Refresh data</button></div></section>
    <section className="report-filters"><label>Period<select value={period} onChange={(event) => setPeriod(event.target.value as "daily" | "monthly")}><option value="daily">Today</option><option value="monthly">Month</option></select></label><label>Month<select disabled={period === "daily" || !month} value={month || ""} onChange={(event) => setMonth(Number(event.target.value))}><option value="" disabled>Select month</option>{MONTH_NAMES.map((name, index) => <option value={index + 1} key={name}>{name}</option>)}</select></label><label>Year<input disabled={period === "daily" || !year} type="number" min="2020" max="2100" value={year || ""} onChange={(event) => setYear(Number(event.target.value))}/></label><label>Player<select value={playerId} onChange={(event) => setPlayerId(event.target.value)}><option value="">All players</option>{players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label><label>Court<select value={courtId} onChange={(event) => setCourtId(event.target.value)}><option value="">All courts</option>{Array.from({ length: 9 }, (_, index) => <option key={index} value={index + 1}>Court {index + 1}</option>)}</select></label><label>Reservation status<select value={reservationStatus} onChange={(event) => setReservationStatus(event.target.value)}><option value="">All statuses</option>{["pending", "confirmed", "checked_in", "playing", "completed", "cancelled", "no_show"].map((status) => <option key={status} value={status}>{label(status)}</option>)}</select></label><label>Shuttlecock<select value={shuttlecock} onChange={(event) => setShuttlecock(event.target.value)}><option value="">All shuttlecocks</option><option>Ling Mei 60</option><option>Ling Mei 10</option></select></label></section>
    <section className="desk-metrics report-metrics"><article><span>Games this month</span><strong>{report?.totalGames ?? 0}</strong><small>Completed only</small></article><article><span>Monthly revenue</span><strong>{formatPeso(report?.totalRevenueCentavos ?? 0)}</strong><small>Completed shuttlecock charges</small></article><article><span>Active players</span><strong>{report?.activePlayers ?? 0}</strong><small>Unique completed-game players</small></article><article><span>Reservations</span><strong>{report?.totalReservations ?? 0}</strong><small>{report?.reservationCounts.completed ?? 0} completed</small></article></section>
    <section className="report-grid">
      <article className="report-card"><div className="section-title"><div><p>Monthly activity</p><h2>Top players</h2></div></div><div className="activity-chart">{report?.playerActivity.length ? report.playerActivity.map((item) => <div key={item.id}><span>{item.name} · {item.gender === "female" ? "F" : item.gender === "male" ? "M" : "—"}</span><i><b style={{ width: `${Math.max(8, item.gamesPlayed / maxGames * 100)}%` }}/></i><strong>{item.gamesPlayed}</strong><small>{formatPeso(item.totalBillCentavos)}</small></div>) : <p className="report-empty">No completed games in this period.</p>}</div></article>
      <article className="report-card"><div className="section-title"><div><p>Equipment</p><h2>Shuttlecock usage</h2></div></div><div className="usage-list">{report?.shuttlecockUsage.map((item) => <div key={item.name}><span>{item.name}</span><strong>{item.games} games</strong></div>)}{!report?.shuttlecockUsage.length && <p className="report-empty">No usage in this period.</p>}</div><div className="reservation-summary"><h3>Reservation status</h3>{Object.entries(report?.reservationCounts ?? {}).map(([status, total]) => <div key={status}><span>{label(status)}</span><strong>{total}</strong></div>)}</div></article>
    </section>
    <section className="desk-metrics report-metrics billing-report-metrics"><article><span>Betting</span><strong>{formatPeso(report?.billingSummary.betCentavos ?? 0)}</strong><small>Recorded bets</small></article><article><span>Shuttlecock contributions</span><strong>{formatPeso(report?.billingSummary.shuttlecockCentavos ?? 0)}</strong><small>Player shares</small></article><article><span>Additional charges</span><strong>{formatPeso(report?.billingSummary.additionalCentavos ?? 0)}</strong><small>Drinks, snacks, penalties</small></article><article><span>Pending payments</span><strong>{formatPeso(report?.billingSummary.pendingCentavos ?? 0)}</strong><small>Unpaid and partial</small></article></section>
    <section className="report-card"><div className="section-title"><div><p>Player billing and checkout</p><h2>Billing history</h2></div><span>{report?.billingRows.length ?? 0} records</span></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Player</th><th>Game</th><th>Bet</th><th>Shuttlecock</th><th>Additional</th><th>Total</th><th>Payment</th></tr></thead><tbody>{report?.billingRows.map((row) => <tr key={`${row.gameId}-${row.playerId}`}><td>{new Date(row.updatedAt).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td><td>{row.playerName}</td><td>{row.gameId.slice(0, 8)}</td><td>{formatPeso(row.betAmountCentavos)}</td><td>{formatPeso(row.shuttlecockContributionCentavos)}</td><td>{formatPeso(row.additionalTotalCentavos)}</td><td><strong>{formatPeso(row.totalDueCentavos)}</strong></td><td><span className={`reservation-status ${row.paymentStatus}`}>{label(row.paymentStatus)}</span></td></tr>)}</tbody></table></div></section>
    {detail && <section className="report-card player-history-card"><div className="section-title"><div><p>Player profile &amp; billing · {new Date(year, month - 1).toLocaleString("en-PH", { month: "long", year: "numeric" })}</p><h2>{detail.name}</h2></div><div className="history-totals"><span><b>{detail.periodSummary.gamesPlayed}</b> games</span><span><b>{formatPeso(detail.periodSummary.totalBillCentavos)}</b> total</span><span><b>{formatPeso(detail.periodSummary.averageCostPerGameCentavos)}</b> average</span></div></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Game</th><th>Bet</th><th>Shuttlecock</th><th>Additional</th><th>Total due</th><th>Payment</th></tr></thead><tbody>{detail.billingHistory.map((bill) => <tr key={`${bill.gameId}-${bill.playerId}`}><td>{new Date(bill.updatedAt).toLocaleDateString("en-PH", { month: "short", day: "2-digit" })}</td><td>{bill.gameId.slice(0, 8)}</td><td>{formatPeso(bill.betAmountCentavos)}</td><td>{formatPeso(bill.shuttlecockContributionCentavos)}</td><td>{formatPeso(bill.additionalTotalCentavos)}</td><td><strong>{formatPeso(bill.totalDueCentavos)}</strong></td><td>{label(bill.paymentStatus)}</td></tr>)}</tbody></table></div></section>}
    <section className="report-card"><div className="section-title"><div><p>Completed records</p><h2>Game history</h2></div><span>{games.length} results</span></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Court</th><th>Players</th><th>Shuttlecock</th><th>Revenue</th><th>Duration</th></tr></thead><tbody>{games.map((game) => <tr key={game.id}><td>{new Date(game.endedAt).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td><td>Court {game.courtId}</td><td>{game.playerNames.join(", ")}</td><td>{game.shuttlecockName}</td><td><strong>{formatPeso(game.billingTotalCentavos > 0 ? game.billingTotalCentavos : game.shuttlecockPriceCentavos)}</strong></td><td>{Math.max(0, Math.round((game.endedAt - game.startedAt) / 60_000))} min</td></tr>)}</tbody></table></div></section>
  </main>;
}
