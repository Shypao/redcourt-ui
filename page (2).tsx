"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { formatPeso } from "../../lib/shuttlecocks";

type MatchRecord = {
  id: string;
  courtId: number;
  courtName: string | null;
  playerNames: string[];
  startedAt: number;
  endedAt: number;
  shuttlecockName: string;
  shuttlecockPriceCentavos: number;
  costPerPlayerCentavos: number;
  winnerName: string | null;
  queueOrder: string[];
  managedBy: string | null;
  billingTotalCentavos: number;
  billingSummary: Record<string, unknown>[];
  substitutionCount: number;
  matchNotes: string | null;
};
type ActivityLog = { id: string; type: string; playerName: string | null; courtId: number | null; gameId: string | null; reservationId: string | null; details: Record<string, unknown>; description: string; managedBy: string | null; createdAt: number };
type LeaderboardEntry = { id: string; name: string; gamesPlayed: number; totalBillCentavos: number; averageCostPerGameCentavos: number };
type SortOption = "newest" | "oldest" | "court" | "revenue" | "duration";

function manilaDayKey(ms: number) {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

function dayParts(dayKey: string) {
  const [year, month, day] = dayKey.split("-").map(Number);
  return { year, month, day };
}

function formatDay(dayKey: string) {
  const { year, month, day } = dayParts(dayKey);
  const label = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
  return dayKey === manilaDayKey(Date.now()) ? `Today · ${label}` : label;
}

function formatTime(ms: number) {
  return new Date(ms).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
}

function minutes(record: MatchRecord) {
  return Math.max(0, Math.round((record.endedAt - record.startedAt) / 60_000));
}

function formatDuration(totalMinutes: number) {
  if (totalMinutes < 1) return "<1 min";
  const hours = Math.floor(totalMinutes / 60);
  const remainder = totalMinutes % 60;
  return hours ? `${hours}h ${remainder}m` : `${remainder} min`;
}

function csvCell(value: string | number) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function htmlEscape(value: string | number) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function rowsForExport(records: MatchRecord[]) {
  return records.map((match, index) => [
    index + 1,
    manilaDayKey(match.endedAt),
    formatTime(match.startedAt),
    formatTime(match.endedAt),
    match.courtId,
    match.courtName || `Court ${match.courtId}`,
    match.playerNames.join("; "),
    match.winnerName || "Not recorded",
    match.shuttlecockName,
    minutes(match),
    ((match.billingTotalCentavos > 0 ? match.billingTotalCentavos : match.shuttlecockPriceCentavos) / 100).toFixed(2),
    (match.queueOrder.length ? match.queueOrder : match.playerNames).join(" → "),
    match.managedBy || "Not recorded",
    match.matchNotes || "",
  ]);
}

const exportHeaders = ["Queue #", "Date", "Started", "Finished", "Court #", "Court name", "Players", "Winner", "Shuttlecock", "Duration (min)", "Revenue (PHP)", "Queue order", "Managed by", "Match notes"];

export default function HistoryPage() {
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedDay, setSelectedDay] = useState("");
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [court, setCourt] = useState("");
  const [player, setPlayer] = useState("");
  const [shuttlecock, setShuttlecock] = useState("");
  const [minDuration, setMinDuration] = useState("");
  const [maxDuration, setMaxDuration] = useState("");
  const [minRevenue, setMinRevenue] = useState("");
  const [maxRevenue, setMaxRevenue] = useState("");
  const [sort, setSort] = useState<SortOption>("newest");
  const [openYears, setOpenYears] = useState<Set<number>>(() => new Set());
  const [openMonths, setOpenMonths] = useState<Set<string>>(() => new Set());
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [activitySearch, setActivitySearch] = useState("");
  const [activityType, setActivityType] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const allMatches: MatchRecord[] = [];
      for (let offset = 0; ; offset += 500) {
        const response = await fetch(`/api/matches?limit=500&offset=${offset}`);
        if (!response.ok) throw new Error("Could not load match history");
        const page = await response.json() as MatchRecord[];
        allMatches.push(...page);
        if (page.length < 500) break;
      }
      const playersResponse = await fetch("/api/players?scope=history");
      if (!playersResponse.ok) throw new Error("Could not load player statistics");
      const activityResponse = await fetch("/api/activity?limit=500");
      setHistory(allMatches);
      setLeaderboard(await playersResponse.json());
      if (activityResponse.ok) setActivity(await activityResponse.json());
      if (allMatches.length) setSelectedDay((current) => {
        if (current) return current;
        const latestDay = manilaDayKey(allMatches[0].endedAt);
        const parts = dayParts(latestDay);
        setYear(String(parts.year));
        setMonth(String(parts.month));
        setOpenYears(new Set([parts.year]));
        setOpenMonths(new Set([`${parts.year}-${parts.month}`]));
        return latestDay;
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load history");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const archive = useMemo(() => {
    const tree = new Map<number, Map<number, Set<string>>>();
    for (const record of history) {
      const key = manilaDayKey(record.endedAt);
      const { year: archiveYear, month: archiveMonth } = dayParts(key);
      if (!tree.has(archiveYear)) tree.set(archiveYear, new Map());
      if (!tree.get(archiveYear)!.has(archiveMonth)) tree.get(archiveYear)!.set(archiveMonth, new Set());
      tree.get(archiveYear)!.get(archiveMonth)!.add(key);
    }
    return [...tree.entries()].sort(([a], [b]) => b - a).map(([archiveYear, months]) => ({
      year: archiveYear,
      months: [...months.entries()].sort(([a], [b]) => b - a).map(([archiveMonth, days]) => ({ month: archiveMonth, days: [...days].sort().reverse() })),
    }));
  }, [history]);

  const years = archive.map((item) => item.year);
  const courts = useMemo(() => [...new Set(history.map((match) => match.courtId))].sort((a, b) => a - b), [history]);
  const shuttlecocks = useMemo(() => [...new Set(history.map((match) => match.shuttlecockName))].sort(), [history]);

  const filtered = useMemo(() => {
    const query = player.trim().toLocaleLowerCase();
    const minMinutes = minDuration === "" ? null : Number(minDuration);
    const maxMinutes = maxDuration === "" ? null : Number(maxDuration);
    const minCentavos = minRevenue === "" ? null : Number(minRevenue) * 100;
    const maxCentavos = maxRevenue === "" ? null : Number(maxRevenue) * 100;
    const records = history.filter((match) => {
      const key = manilaDayKey(match.endedAt);
      const parts = dayParts(key);
      const duration = minutes(match);
      if (selectedDay && key !== selectedDay) return false;
      if (!selectedDay && year && parts.year !== Number(year)) return false;
      if (!selectedDay && month && parts.month !== Number(month)) return false;
      if (court && match.courtId !== Number(court)) return false;
      if (query && !match.playerNames.some((name) => name.toLocaleLowerCase().includes(query))) return false;
      if (shuttlecock && match.shuttlecockName !== shuttlecock) return false;
      if (minMinutes !== null && duration < minMinutes) return false;
      if (maxMinutes !== null && duration > maxMinutes) return false;
      const matchRevenue = match.billingTotalCentavos > 0 ? match.billingTotalCentavos : match.shuttlecockPriceCentavos;
      if (minCentavos !== null && matchRevenue < minCentavos) return false;
      if (maxCentavos !== null && matchRevenue > maxCentavos) return false;
      return true;
    });
    return records.sort((a, b) => {
      if (sort === "oldest") return a.endedAt - b.endedAt;
      if (sort === "court") return a.courtId - b.courtId || b.endedAt - a.endedAt;
      if (sort === "revenue") return (b.billingTotalCentavos || b.shuttlecockPriceCentavos) - (a.billingTotalCentavos || a.shuttlecockPriceCentavos);
      if (sort === "duration") return minutes(b) - minutes(a);
      return b.endedAt - a.endedAt;
    });
  }, [history, selectedDay, year, month, court, player, shuttlecock, minDuration, maxDuration, minRevenue, maxRevenue, sort]);

  const summary = useMemo(() => {
    const players = new Map<string, number>();
    const courtUsage = new Map<number, number>();
    const shuttleUsage = new Map<string, number>();
    let duration = 0;
    let revenue = 0;
    for (const match of filtered) {
      const matchMinutes = minutes(match);
      duration += matchMinutes;
      revenue += match.billingTotalCentavos > 0 ? match.billingTotalCentavos : match.shuttlecockPriceCentavos;
      courtUsage.set(match.courtId, (courtUsage.get(match.courtId) ?? 0) + matchMinutes);
      shuttleUsage.set(match.shuttlecockName, (shuttleUsage.get(match.shuttlecockName) ?? 0) + 1);
      for (const name of new Set(match.playerNames)) players.set(name, (players.get(name) ?? 0) + 1);
    }
    const top = <T,>(map: Map<T, number>) => [...map.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
    return { matches: filtered.length, players: players.size, revenue, duration, average: filtered.length ? Math.round(duration / filtered.length) : 0, court: top(courtUsage), player: top(players), shuttlecock: top(shuttleUsage) };
  }, [filtered]);
  const filteredActivity = useMemo(() => { const query = activitySearch.trim().toLowerCase(); return activity.filter((log) => (!activityType || log.type === activityType) && (!query || `${log.playerName ?? ""} ${log.type} ${log.description} ${log.gameId ?? ""} ${log.reservationId ?? ""}`.toLowerCase().includes(query))); }, [activity, activitySearch, activityType]);
  const activityTypes = useMemo(() => [...new Set(activity.map((log) => log.type))].sort(), [activity]);

  function chooseDay(dayKey: string) {
    const parts = dayParts(dayKey);
    setSelectedDay(dayKey);
    setYear(String(parts.year));
    setMonth(String(parts.month));
  }

  function clearFilters() {
    setSelectedDay(""); setYear(""); setMonth(""); setCourt(""); setPlayer(""); setShuttlecock(""); setMinDuration(""); setMaxDuration(""); setMinRevenue(""); setMaxRevenue(""); setSort("newest");
  }

  function download(content: string, type: string, extension: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `redcourt-history-${selectedDay}.${extension}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportCsv() {
    const content = [exportHeaders, ...rowsForExport(filtered)].map((row) => row.map(csvCell).join(",")).join("\n");
    download(`\uFEFF${content}`, "text/csv;charset=utf-8", "csv");
  }

  function exportExcel() {
    const rows = [exportHeaders, ...rowsForExport(filtered)].map((row) => `<Row>${row.map((cell) => `<Cell><Data ss:Type="${typeof cell === "number" ? "Number" : "String"}">${htmlEscape(cell)}</Data></Cell>`).join("")}</Row>`).join("");
    download(`<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${htmlEscape(selectedDay)}"><Table>${rows}</Table></Worksheet></Workbook>`, "application/vnd.ms-excel", "xls");
  }

  function exportPdf() {
    const popup = window.open("", "_blank");
    if (!popup) return;
    popup.opener = null;
    const body = rowsForExport(filtered).map((row) => `<tr>${row.slice(0, 11).map((cell) => `<td>${htmlEscape(cell)}</td>`).join("")}</tr>`).join("");
    popup.document.write(`<!doctype html><html><head><title>RedCourt History ${htmlEscape(selectedDay)}</title><style>@page{size:landscape;margin:12mm}body{font-family:Arial;color:#241f20}h1{color:#98152d}table{width:100%;border-collapse:collapse;font-size:9px}th,td{border:1px solid #ddd;padding:5px;text-align:left}th{background:#f7e9ec}</style></head><body><h1>RedCourt Daily History · ${htmlEscape(selectedDay)}</h1><p>${filtered.length} matches · ${htmlEscape(formatPeso(summary.revenue))} revenue</p><table><thead><tr>${exportHeaders.slice(0, 11).map((header) => `<th>${htmlEscape(header)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table><script>window.onload=()=>window.print()<\/script></body></html>`);
    popup.document.close();
  }

  function resetHistory() {
    const confirmation = window.prompt("This permanently clears every RedCourt record. Type RESET REDCOURT to continue.");
    if (confirmation !== "RESET REDCOURT") return;
    void fetch("/api/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation }) }).then(async (response) => {
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        setError(result.error ?? "Could not reset RedCourt history");
        return;
      }
      await load();
    });
  }

  return (
    <main className="app-shell history-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Back to queue"><span className="brand-logo-frame"><Image src="/red-court-logo.png" alt="Red Court Sports Center" width={228} height={228} priority /></span></Link>
        <div className="session-status"><span /> Complete history</div>
        <Link className="quiet-button" href="/">Back to queue</Link>
        <button className="quiet-button" onClick={() => void load()}>Refresh</button>
        <button className="quiet-button" onClick={resetHistory}>Reset history</button>
      </header>

      <section className="hero compact-history-hero">
        <div><p className="eyebrow">Red Court Sports Center · Daily records</p><h1>Every match.<br />Every day.</h1><p className="hero-copy">Browse the complete archive by year, month, and day, then filter or export a daily operations record.</p></div>
        <div className="stats"><div><strong>{history.length}</strong><span>Matches logged</span></div><div><strong>{archive.length}</strong><span>Years archived</span></div></div>
      </section>

      <section className="history-layout">
        <aside className="history-archive">
          <div className="panel-heading"><div><p className="section-kicker">Archive</p><h2>Browse dates</h2></div></div>
          {archive.length === 0 ? <p className="archive-empty">No completed games yet.</p> : archive.map((yearGroup) => {
            const yearOpen = openYears.has(yearGroup.year);
            return <div className="archive-year" key={yearGroup.year}>
              <button onClick={() => setOpenYears((current) => { const next = new Set(current); if (next.has(yearGroup.year)) next.delete(yearGroup.year); else next.add(yearGroup.year); return next; })}><span>{yearOpen ? "−" : "+"}</span>{yearGroup.year}</button>
              {yearOpen && <div className="archive-months">{yearGroup.months.map((monthGroup) => {
                const key = `${yearGroup.year}-${monthGroup.month}`;
                const monthOpen = openMonths.has(key);
                const monthName = new Date(Date.UTC(2000, monthGroup.month - 1, 1)).toLocaleDateString("en-PH", { month: "long", timeZone: "UTC" });
                return <div key={key}><button onClick={() => setOpenMonths((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; })}><span>{monthOpen ? "−" : "+"}</span>{monthName}<small>{monthGroup.days.length}</small></button>{monthOpen && <div className="archive-days">{monthGroup.days.map((day) => <button className={selectedDay === day ? "active" : ""} key={day} onClick={() => chooseDay(day)}>{formatDay(day)}</button>)}</div>}</div>;
              })}</div>}
            </div>;
          })}
        </aside>

        <div className="history-main">
          <section className="history-filter-card">
            <div className="history-section-head"><div><p className="section-kicker">Find a record</p><h2>History filters</h2></div><button className="text-button" onClick={clearFilters}>Clear all</button></div>
            <div className="history-filters">
              <label>Date<input type="date" value={selectedDay} onChange={(event) => event.target.value ? chooseDay(event.target.value) : setSelectedDay("")} /></label>
              <label>Year<select value={year} onChange={(event) => { setYear(event.target.value); setSelectedDay(""); }}><option value="">Every year</option>{years.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label>Month<select value={month} onChange={(event) => { setMonth(event.target.value); setSelectedDay(""); }}><option value="">Every month</option>{Array.from({ length: 12 }, (_, index) => <option value={index + 1} key={index}>{new Date(Date.UTC(2000, index, 1)).toLocaleDateString("en-PH", { month: "long", timeZone: "UTC" })}</option>)}</select></label>
              <label>Court<select value={court} onChange={(event) => setCourt(event.target.value)}><option value="">Every court</option>{courts.map((item) => <option key={item} value={item}>Court {item}</option>)}</select></label>
              <label>Player<input type="search" value={player} onChange={(event) => setPlayer(event.target.value)} placeholder="Search player name" /></label>
              <label>Shuttlecock<select value={shuttlecock} onChange={(event) => setShuttlecock(event.target.value)}><option value="">Every brand</option>{shuttlecocks.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label>Duration from<input type="number" min="0" value={minDuration} onChange={(event) => setMinDuration(event.target.value)} placeholder="Minutes" /></label>
              <label>Duration to<input type="number" min="0" value={maxDuration} onChange={(event) => setMaxDuration(event.target.value)} placeholder="Minutes" /></label>
              <label>Revenue from<input type="number" min="0" step="0.01" value={minRevenue} onChange={(event) => setMinRevenue(event.target.value)} placeholder="PHP" /></label>
              <label>Revenue to<input type="number" min="0" step="0.01" value={maxRevenue} onChange={(event) => setMaxRevenue(event.target.value)} placeholder="PHP" /></label>
              <label>Sort by<select value={sort} onChange={(event) => setSort(event.target.value as SortOption)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="court">Court number</option><option value="revenue">Revenue</option><option value="duration">Duration</option></select></label>
            </div>
          </section>

          <section className="daily-summary">
            <div className="history-section-head"><div><p className="section-kicker">{selectedDay ? formatDay(selectedDay) : "Filtered period"}</p><h2>Daily summary</h2></div><div className="export-actions"><button disabled={!selectedDay || !filtered.length} onClick={exportPdf}>PDF</button><button disabled={!selectedDay || !filtered.length} onClick={exportExcel}>Excel</button><button disabled={!selectedDay || !filtered.length} onClick={exportCsv}>CSV</button></div></div>
            <div className="daily-stat-grid">
              <article><span>Total matches</span><strong>{summary.matches}</strong></article><article><span>Total players</span><strong>{summary.players}</strong></article><article><span>Total revenue</span><strong>{formatPeso(summary.revenue)}</strong></article><article><span>Total court usage</span><strong>{formatDuration(summary.duration)}</strong></article><article><span>Average duration</span><strong>{formatDuration(summary.average)}</strong></article><article><span>Most active court</span><strong>{summary.court ? `Court ${summary.court[0]}` : "—"}</strong><small>{summary.court ? formatDuration(summary.court[1]) : "No usage"}</small></article><article><span>Most active player</span><strong>{summary.player?.[0] ?? "—"}</strong><small>{summary.player ? `${summary.player[1]} matches` : "No matches"}</small></article><article><span>Shuttlecock usage</span><strong>{summary.shuttlecock?.[0] ?? "—"}</strong><small>{summary.shuttlecock ? `${summary.shuttlecock[1]} used` : "None logged"}</small></article>
            </div>
          </section>

          <section className="history-records">
            <div className="history-section-head"><div><p className="section-kicker">Completed games</p><h2>{filtered.length} match{filtered.length === 1 ? "" : "es"}</h2></div></div>
            {loading ? <p className="archive-empty">Loading complete archive…</p> : error ? <p className="history-error">{error}</p> : filtered.length === 0 ? <div className="empty-state"><span>⌕</span><p>No matches found</p><small>Try another date or clear one of the filters.</small></div> : <div className="complete-history-table"><table><thead><tr><th>Queue</th><th>Started</th><th>Finished</th><th>Court</th><th>Players</th><th>Winner</th><th>Match notes</th><th>Shuttlecock</th><th>Duration</th><th>Revenue</th><th>Managed by</th></tr></thead><tbody>{filtered.map((match, index) => <tr key={match.id}><td><strong>#{index + 1}</strong><small>{(match.queueOrder.length ? match.queueOrder : match.playerNames).join(" → ")}</small></td><td>{formatTime(match.startedAt)}</td><td>{formatTime(match.endedAt)}</td><td><strong>Court {match.courtId}</strong><small>{match.courtName || "No custom name"}{match.substitutionCount ? ` · ${match.substitutionCount} substitution` : ""}</small></td><td>{match.playerNames.join(" · ")}</td><td>{match.winnerName || "—"}</td><td>{match.matchNotes || "—"}</td><td>{match.shuttlecockName}</td><td>{formatDuration(minutes(match))}</td><td><strong>{formatPeso(match.billingTotalCentavos > 0 ? match.billingTotalCentavos : match.shuttlecockPriceCentavos)}</strong></td><td>{match.managedBy || "—"}</td></tr>)}</tbody></table></div>}
          </section>

          <section className="history-records activity-log-card"><div className="history-section-head"><div><p className="section-kicker">Queue, standby, court, substitution, billing</p><h2>Operations activity log</h2></div><span>{filteredActivity.length} events</span></div><div className="activity-log-filters"><input type="search" placeholder="Search player, game, reservation, or details…" value={activitySearch} onChange={(event) => setActivitySearch(event.target.value)}/><select value={activityType} onChange={(event) => setActivityType(event.target.value)}><option value="">All activity types</option>{activityTypes.map((type) => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></div><div className="complete-history-table"><table><thead><tr><th>Date &amp; time</th><th>Activity</th><th>Player</th><th>Court</th><th>References</th><th>Details</th><th>Staff</th></tr></thead><tbody>{filteredActivity.map((log) => <tr key={log.id}><td>{new Date(log.createdAt).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" })}</td><td><strong>{log.type.replaceAll("_", " ")}</strong></td><td>{log.playerName || "—"}</td><td>{log.courtId ? `Court ${log.courtId}` : "—"}</td><td><small>{log.gameId ? `Game ${log.gameId.slice(0, 8)}` : ""}{log.reservationId ? ` Reservation ${log.reservationId.slice(0, 8)}` : ""}</small></td><td><small>{log.description}</small></td><td>{log.managedBy || "—"}</td></tr>)}</tbody></table></div></section>

          <section className="history-records leaderboard-history">
            <div className="history-section-head"><div><p className="section-kicker">Existing player statistics</p><h2>All-time leaderboard</h2></div></div>
            <div className="complete-history-table"><table><thead><tr><th>Rank</th><th>Player</th><th>Games played</th><th>Total bill</th><th>Average / game</th></tr></thead><tbody>{leaderboard.map((entry, index) => <tr key={entry.id}><td>#{index + 1}</td><td><strong>{entry.name}</strong></td><td>{entry.gamesPlayed}</td><td>{formatPeso(entry.totalBillCentavos)}</td><td>{formatPeso(entry.averageCostPerGameCentavos)}</td></tr>)}</tbody></table></div>
          </section>
        </div>
      </section>

      <footer><p>Red Court Sports Center · Complete records</p><span>All times shown in Manila time</span></footer>
    </main>
  );
}
