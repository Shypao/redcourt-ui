"use client";
/* eslint-disable @next/next/no-img-element -- Raw local logos avoid the image optimizer 400 response in Vinext. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PlayerLevelModal, { type PlayerDraft } from "./components/PlayerLevelModal";
import PlayerBillingModal, { type BillingSummary } from "./components/PlayerBillingModal";
import { BettingModal, CourtLineupModal, MatchFinishModal } from "./components/CourtManagementModals";
import { normalizePlayerLevel, playerLevelClass, type PlayerLevel } from "../lib/player-levels";
import {
  formatPeso,
  NO_SHUTTLECOCK,
  SHUTTLECOCKS,
  shuttlecockTotalPriceCentavos,
  type ShuttlecockId,
} from "../lib/shuttlecocks";

// The database is authoritative for both waiting and standby state. Browser
// storage is intentionally limited to harmless display preferences so one
// staff device can never restore players cleared by another device.
type Player = { id: string; name: string; joinedAt: number; level: PlayerLevel; gender?: string; priority?: boolean; reservationId?: string | null; notes?: string | null };
type LivePlayer = { playerId: string; playerName: string; playerLevel: PlayerLevel; playerGender?: string };
type LiveGame = {
  id: string;
  courtId: number;
  shuttlecockId: string;
  shuttlecockName: string;
  shuttlecockPriceCentavos: number;
  shuttlecocksUsed?: number;
  currentRevenueCentavos?: number;
  bettingCentavos?: number;
  bettingStatus?: string;
  startedAt: number;
  players: LivePlayer[];
};
// Reservation details already live in the front-desk API response — surfacing
// them here lets the queue dashboard show "Reserved by / time / notes"
// without any backend changes.
type CourtReservation = {
  id: string;
  startsAt: number;
  endsAt: number;
  customerName: string;
  contact: string | null;
  playerCount: number;
  status: string;
  notes: string | null;
};
type DeskCourt = {
  id: number;
  status: "available" | "reserved" | "playing" | "maintenance";
  maintenance: boolean;
  maintenanceNote: string | null;
  game: LiveGame | null;
  reservation: CourtReservation | null;
};
type DeskData = { courts: DeskCourt[] };
// Standby is deliberately separate from the waiting queue. Staff create each
// table explicitly by selecting waiting players and clicking the move button.
type StandbyTable = { tableNumber: number; players: Player[]; ready: boolean };
type CourtStatusFilter = "available" | "reserved";
type PlayerCost = { playerId: string; playerName: string; costCentavos: number };
type MatchRecord = {
  id: string;
  courtId: number;
  playerNames: string[];
  startedAt: number;
  endedAt: number;
  shuttlecockName: string;
  shuttlecockPriceCentavos: number;
  costPerPlayerCentavos: number;
  playerCosts: PlayerCost[];
};
type LeaderboardEntry = {
  id: string;
  name: string;
  level: PlayerLevel;
  timesPlayed: number;
  gamesPlayed: number;
  totalBillCentavos: number;
  averageCostPerGameCentavos: number;
};
type DashboardStats = {
  totalGames: number;
  totalRevenueCentavos: number;
  todayRevenueCentavos: number;
  mostActivePlayer: { name: string; gamesPlayed: number } | null;
  mostUsedShuttlecock: { name: string; games: number } | null;
  pendingPaymentsCentavos: number;
  pendingPaymentRecords: number;
};

const placeholderCourts: DeskCourt[] = Array.from({ length: 9 }, (_, index) => ({
  id: index + 1,
  status: "available",
  maintenance: false,
  maintenanceNote: null,
  game: null,
  reservation: null,
}));

// The shuttlecock field always shows a real value by default so staff don't
// have to remember to set it — they can still switch it to "None yet" for a
// genuine no-shuttlecock walk-in.
const DEFAULT_SHUTTLECOCK_ID = Object.keys(SHUTTLECOCKS)[0] as ShuttlecockId;

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatTimer(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

function formatQueueMinutes(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function courtStatusLabel(court: DeskCourt) {
  if (court.game) return "Playing";
  if (court.status === "maintenance") return "Maintenance";
  if (court.status === "reserved") return "Reserved";
  return "Available";
}

const formatClockTime = (value: number) =>
  new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// A court is "finishing soon" when it's occupied by a reservation whose
// booked end time is under 5 minutes away — walk-in games have no scheduled
// end time, so they're never counted here.
function minutesUntilReservationEnds(court: DeskCourt, now: number) {
  if (!court.reservation) return null;
  const remainingMs = court.reservation.endsAt - now;
  if (remainingMs <= 0) return null;
  return Math.ceil(remainingMs / 60000);
}

const emptyDashboard: DashboardStats = {
  totalGames: 0,
  totalRevenueCentavos: 0,
  todayRevenueCentavos: 0,
  mostActivePlayer: null,
  mostUsedShuttlecock: null,
  pendingPaymentsCentavos: 0,
  pendingPaymentRecords: 0,
};

export default function Home() {
  const [queue, setQueue] = useState<Player[]>([]);
  const [desk, setDesk] = useState<DeskData | null>(null);
  const [shuttlecocks, setShuttlecocks] = useState<Record<number, ShuttlecockId | "">>({});
  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [newPlayer, setNewPlayer] = useState<PlayerDraft>({ name: "", level: "" });
  const [search, setSearch] = useState("");
  const [queueLevel, setQueueLevel] = useState("");
  const [queueGender, setQueueGender] = useState("");
  const [pairingMode, setPairingMode] = useState("match_level");
  const [queueMessage, setQueueMessage] = useState("");
  const [playerAddedMessage, setPlayerAddedMessage] = useState("");
  const [addingPlayer, setAddingPlayer] = useState(false);
  const [movingSelection, setMovingSelection] = useState(false);
  const [resettingSession, setResettingSession] = useState(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [standbyTables, setStandbyTables] = useState<StandbyTable[]>([]);
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [dashboard, setDashboard] = useState<DashboardStats>(emptyDashboard);
  // Keep the server render and the browser's first render identical. The live
  // clock starts only after hydration, preventing 15:00/14:59 timer mismatches.
  const [now, setNow] = useState(0);
  const [finishingCourtIds, setFinishingCourtIds] = useState<Set<number>>(
    () => new Set(),
  );
  const [courtErrors, setCourtErrors] = useState<Record<number, string>>({});
  const [revenueHidden, setRevenueHidden] = useState(true);
  const [endingDay, setEndingDay] = useState(false);
  const [dayEndMessage, setDayEndMessage] = useState("");

  // Court Status Filters — unchecked means "no filter applied", so both
  // empty shows every court, matching the requested default behavior.
  const [courtStatusFilters, setCourtStatusFilters] = useState<Set<CourtStatusFilter>>(() => new Set());
  const [courtNumberQuery, setCourtNumberQuery] = useState("");
  const [courtPlayerQuery, setCourtPlayerQuery] = useState("");
  const [courtMenuId, setCourtMenuId] = useState<number | null>(null);
  const [courtActionMessage, setCourtActionMessage] = useState("");
  const [assigningTable, setAssigningTable] = useState<number | null>(null);
  const [pendingCourtAssignment, setPendingCourtAssignment] = useState<{ tableNumber: number; courtId: number } | null>(null);
  const [assignmentShuttlecockId, setAssignmentShuttlecockId] = useState<ShuttlecockId>(DEFAULT_SHUTTLECOCK_ID);
  const [returningTable, setReturningTable] = useState<number | null>(null);
  const [finishModalCourtId, setFinishModalCourtId] = useState<number | null>(null);
  const [profilePlayer, setProfilePlayer] = useState<Player | null>(null);
  const [playerPendingRemoval, setPlayerPendingRemoval] = useState<Player | null>(null);
  const [removingPlayer, setRemovingPlayer] = useState(false);
  const [removePlayerError, setRemovePlayerError] = useState("");
  const [standbyPendingRemoval, setStandbyPendingRemoval] = useState<{ tableNumber: number; player: Player } | null>(null);
  const [removingStandbyPlayer, setRemovingStandbyPlayer] = useState(false);
  const [standbyRemoveError, setStandbyRemoveError] = useState("");
  const [billingPlayerId, setBillingPlayerId] = useState<string | null>(null);
  const [editingCourtId, setEditingCourtId] = useState<number | null>(null);
  const [bettingCourtId, setBettingCourtId] = useState<number | null>(null);

  const courts = desk?.courts ?? placeholderCourts;

  useEffect(() => {
    const saved = window.localStorage.getItem("revenue-hidden");
    if (saved !== null) setRevenueHidden(saved === "true");
  }, []);

  function toggleRevenueVisibility() {
    setRevenueHidden((current) => {
      const next = !current;
      window.localStorage.setItem("revenue-hidden", String(next));
      return next;
    });
  }

  async function updateShuttlecock(courtId: number, shuttlecockId: string) {
    const court = courts.find((item) => item.id === courtId);
    if (!court?.game) return;
    setCourtErrors((current) => ({ ...current, [courtId]: "" }));
    try {
      const response = await fetch("/api/games", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: court.game.id, shuttlecockId }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(result.error ?? "Could not update the shuttlecock");
      }
    } catch (error) {
      setCourtErrors((current) => ({
        ...current,
        [courtId]: error instanceof Error ? error.message : "Could not update the shuttlecock",
      }));
      return;
    }
    await loadDesk();
  }

  function refreshStats() {
    fetch("/api/matches?scope=current_day")
      .then((res) => res.json())
      .then(setHistory)
      .catch(() => {});
    fetch("/api/players")
      .then((res) => res.json())
      .then((players: LeaderboardEntry[]) => setLeaderboard(players.filter((player) => player.gamesPlayed > 0)))
      .catch(() => {});
    fetch("/api/stats?scope=current_day")
      .then((res) => res.json())
      .then(setDashboard)
      .catch(() => {});
  }

  const loadDesk = useCallback(async () => {
    try {
      const res = await fetch("/api/front-desk");
      if (res.ok) setDesk(await res.json());
    } catch {
      // Keep showing the last known state if a poll fails.
    }
  }, []);

  const loadQueue = useCallback(async () => {
    try {
      const response = await fetch("/api/queue");
      if (!response.ok) return;
      const data = await response.json() as { queue: Player[]; standbyTables: StandbyTable[] };
      setQueue(data.queue.map((player) => ({ ...player, level: normalizePlayerLevel(player.level) })));
      setStandbyTables(data.standbyTables.map((table) => ({ ...table, players: table.players.map((player) => ({ ...player, level: normalizePlayerLevel(player.level) })) })));
    } catch { /* Keep the last server-confirmed state if a request fails. */ }
  }, []);

  useEffect(() => {
    refreshStats();
  }, []);

  // Poll the shared court state so this page and Front Desk always agree on
  // what's available, reserved, playing, or under maintenance.
  useEffect(() => {
    loadDesk();
    void loadQueue();
    const poll = window.setInterval(loadDesk, 4000);
    return () => window.clearInterval(poll);
  }, [loadDesk, loadQueue]);

  useEffect(() => {
    // Remove queue snapshots written by older releases. Operational state now
    // comes only from D1 so cleared players cannot return from another device.
    window.localStorage.removeItem("shuttle-queue-state");
  }, []);

  useEffect(() => {
    if (!courts.some((court) => court.game) && queue.length === 0) return;
    const initial = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, [courts, queue.length]);

  const playingCount = useMemo(
    () => courts.reduce((total, court) => total + (court.game?.players.length ?? 0), 0),
    [courts],
  );

  // Queue Dashboard Filtering — court status checkboxes plus court-number and
  // player-name search, all applied instantly on the client (no refetch).
  const filteredCourts = useMemo(() => {
    const numberQuery = courtNumberQuery.trim();
    const nameQuery = courtPlayerQuery.trim().toLocaleLowerCase();
    return courts.filter((court) => {
      if (courtStatusFilters.size > 0 && !courtStatusFilters.has(court.status as CourtStatusFilter)) return false;
      if (numberQuery && !String(court.id).includes(numberQuery)) return false;
      if (nameQuery) {
        const gameMatch = court.game?.players.some((player) => player.playerName.toLocaleLowerCase().includes(nameQuery));
        const reservationMatch = court.reservation?.customerName.toLocaleLowerCase().includes(nameQuery);
        if (!gameMatch && !reservationMatch) return false;
      }
      return true;
    });
  }, [courts, courtStatusFilters, courtNumberQuery, courtPlayerQuery]);

  function toggleCourtStatusFilter(filter: CourtStatusFilter) {
    setCourtStatusFilters((current) => {
      const next = new Set(current);
      if (next.has(filter)) next.delete(filter); else next.add(filter);
      return next;
    });
  }

  // Dashboard statistics summary cards.
  const dashboardCounts = useMemo(() => ({
    available: courts.filter((court) => court.status === "available").length,
    reserved: courts.filter((court) => court.status === "reserved").length,
    activeMatches: courts.filter((court) => court.game).length,
    standbyReady: standbyTables.filter((table) => table.ready).length,
    priority: queue.filter((player) => now - player.joinedAt >= 15 * 60_000).length,
    finishingSoon: courts.filter((court) => {
      const minutesLeft = minutesUntilReservationEnds(court, now);
      return court.game !== null && minutesLeft !== null && minutesLeft <= 5;
    }).length,
  }), [courts, standbyTables, queue, now]);

  const orderedQueue = useMemo(() => [...queue].sort((a, b) => {
    const aPriority = now - a.joinedAt >= 15 * 60_000;
    const bPriority = now - b.joinedAt >= 15 * 60_000;
    return Number(bPriority) - Number(aPriority) || a.joinedAt - b.joinedAt;
  }), [queue, now]);

  const visibleQueue = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return orderedQueue
      .map((player, queueIndex) => ({ player, queueIndex }))
      .filter(({ player }) => player.name.toLocaleLowerCase().includes(query) && (!queueLevel || player.level === queueLevel) && (!queueGender || player.gender === queueGender));
  }, [orderedQueue, search, queueLevel, queueGender]);

  async function autoPairPlayers() {
    setQueueMessage("");
    const response = await fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "auto_pair", mode: pairingMode }) });
    const result = await response.json().catch(() => ({}));
    setQueueMessage(response.ok ? `${result.tablesCreated} standby table${result.tablesCreated === 1 ? "" : "s"} created automatically.` : result.error || "Could not create standby tables");
    if (response.ok) { setSelectedPlayerIds(new Set()); await loadQueue(); }
  }

  async function bulkQueueAction(action: "remove" | "level", level?: string) {
    const ids = [...selectedPlayerIds];
    if (!ids.length) return;
    const response = await fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, playerIds: ids, level }) });
    if (response.ok) { setQueueMessage(`${ids.length} player${ids.length === 1 ? "" : "s"} updated.`); setSelectedPlayerIds(new Set()); await loadQueue(); }
  }

  async function addPlayer() {
    if (addingPlayer) return false;
    const cleanName = newPlayer.name.trim();
    if (!cleanName || !newPlayer.gender || !newPlayer.level) return false;
    setQueueMessage("");
    setPlayerAddedMessage("");
    const id = crypto.randomUUID();
    setAddingPlayer(true);
    try {
      const response = await fetch("/api/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, name: cleanName, level: newPlayer.level, gender: newPlayer.gender }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setQueueMessage(result.error || "Could not add this player."); return false; }
    } catch { setQueueMessage("Could not add this player. Please try again."); return false; }
    finally { setAddingPlayer(false); }
    setNewPlayer({ name: "", level: "" });
    setQueueMessage(`${cleanName} was added to the Waiting Queue. You can add another player.`);
    const addedMessage = `${cleanName} is now in the Waiting Queue.`;
    setPlayerAddedMessage(addedMessage);
    window.setTimeout(() => setPlayerAddedMessage((current) => current === addedMessage ? "" : current), 2800);
    await loadQueue();
    return true;
  }

  function selectShuttlecock(courtId: number, shuttlecockId: string) {
    setShuttlecocks((current) => ({ ...current, [courtId]: shuttlecockId as ShuttlecockId }));
  }

  // Shuttlecock is required for every game, so this always resolves to a
  // real id — the default one until staff picks a different brand.
  function resolveShuttlecockId(courtId: number): ShuttlecockId {
    const value = shuttlecocks[courtId];
    return value || DEFAULT_SHUTTLECOCK_ID;
  }

  function togglePlayerSelection(playerId: string) {
    setSelectedPlayerIds((current) => {
      const next = new Set(current);
      if (next.has(playerId)) {
        next.delete(playerId);
      } else if (next.size < 4) {
        next.add(playerId);
      }
      return next;
    });
  }

  async function removePlayer(playerId: string) {
    if (removingPlayer) return;
    setRemovingPlayer(true);
    setRemovePlayerError("");
    try {
      const response = await fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", playerId }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setRemovePlayerError(result.error || "Could not remove this player. Please try again.");
        return;
      }
    } catch {
      setRemovePlayerError("Could not remove this player. Please try again.");
      return;
    } finally {
      setRemovingPlayer(false);
    }
    setQueue((current) => current.filter((player) => player.id !== playerId));
    setSelectedPlayerIds((current) => {
      const next = new Set(current);
      next.delete(playerId);
      return next;
    });
    setQueueMessage(`${playerPendingRemoval?.name ?? "Player"} was removed from the Waiting Queue.`);
    setPlayerPendingRemoval(null);
  }

  async function moveSelectedToStandby() {
    const chosen = queue.filter((player) => selectedPlayerIds.has(player.id));
    if (!chosen.length || movingSelection) return;
    const tableNumber = standbyTables.reduce((max, table) => Math.max(max, table.tableNumber), 0) + 1;
    setMovingSelection(true);
    setQueueMessage("");
    try {
      const response = await fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "standby", playerIds: chosen.map((player) => player.id), tableNumber }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setQueueMessage(result.error || "Could not move the selected players to standby.");
        return;
      }
      setSelectedPlayerIds(new Set());
      await loadQueue();
      setQueueMessage(`${chosen.length} player${chosen.length === 1 ? "" : "s"} moved to Standby Table #${tableNumber}.`);
    } catch {
      setQueueMessage("Could not move the selected players to standby. Please try again.");
    } finally {
      setMovingSelection(false);
    }
  }

  async function removeStandbyPlayer(tableNumber: number, playerId: string) {
    if (removingStandbyPlayer) return;
    setRemovingStandbyPlayer(true);
    setStandbyRemoveError("");
    try {
      const response = await fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "back", playerId }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setStandbyRemoveError(result.error || "Could not move this player back to the Waiting Queue. Please try again.");
        return;
      }
    } catch {
      setStandbyRemoveError("Could not move this player back to the Waiting Queue. Please try again.");
      return;
    } finally {
      setRemovingStandbyPlayer(false);
    }
    await loadQueue();
    setQueueMessage(`${standbyPendingRemoval?.player.name ?? "Player"} was moved from Standby Table #${tableNumber} to the Waiting Queue.`);
    setStandbyPendingRemoval(null);
  }

  const updateQueueBilling = useCallback((summary: BillingSummary) => { void summary; }, []);

  function savePlayerNotes(player: Player) {
    void fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "notes", playerId: player.id, notes: player.notes ?? "" }) });
    setQueue((current) => current.map((entry) => entry.id === player.id ? { ...entry, notes: player.notes } : entry));
  }

  async function finishMatch(courtId: number, winnerName: string, notes: string) {
    const court = courts.find((item) => item.id === courtId);
    if (!court?.game) return;
    const game = court.game;
    setFinishingCourtIds((current) => new Set(current).add(courtId));
    setCourtErrors((current) => ({ ...current, [courtId]: "" }));

    try {
      const response = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "finish", gameId: game.id, winnerName, notes }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(result.error ?? "Could not save this game");
      }
    } catch (error) {
      setCourtErrors((current) => ({
        ...current,
        [courtId]: error instanceof Error ? error.message : "Could not save this game",
      }));
      setFinishingCourtIds((current) => {
        const next = new Set(current);
        next.delete(courtId);
        return next;
      });
      throw error;
    }
    setFinishingCourtIds((current) => {
      const next = new Set(current);
      next.delete(courtId);
      return next;
    });
    setFinishModalCourtId(null);
    await Promise.all([loadDesk(), loadQueue()]);
    refreshStats();
  }

  async function moveMatch(sourceCourtId: number, destinationCourtId: number) {
    if (sourceCourtId === destinationCourtId) return;
    const source = courts.find((court) => court.id === sourceCourtId);
    if (!source?.game) return;
    setCourtErrors((current) => ({ ...current, [sourceCourtId]: "" }));
    try {
      const response = await fetch("/api/games", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: source.game.id, courtId: destinationCourtId }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(result.error ?? "Could not move this game");
      }
    } catch (error) {
      setCourtErrors((current) => ({
        ...current,
        [sourceCourtId]: error instanceof Error ? error.message : "Could not move this game",
      }));
      return;
    }
    await loadDesk();
  }

  // Assigns every player in a standby table to a chosen open court, reusing
  // the same /api/games start action the regular "Start match" flow uses.
  async function assignTableToCourt(tableNumber: number, courtId: number, shuttlecockId: ShuttlecockId) {
    const table = standbyTables.find((item) => item.tableNumber === tableNumber);
    const court = courts.find((item) => item.id === courtId);
    if (!table || !table.players.length || !court || court.game || court.status !== "available") return;
    setAssigningTable(tableNumber);
    setCourtErrors((current) => ({ ...current, [courtId]: "" }));
    try {
      const response = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          courtId,
          shuttlecockId,
          players: table.players.map((player) => ({ id: player.id, name: player.name, level: player.level, gender: player.gender })),
          queueOrder: table.players.map((player) => player.name),
        }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(result.error ?? "Could not assign this table");
      }
    } catch (error) {
      setCourtErrors((current) => ({
        ...current,
        [courtId]: error instanceof Error ? error.message : "Could not assign this table",
      }));
      setAssigningTable(null);
      return;
    }
    setStandbyTables((current) => current.filter((item) => item.tableNumber !== tableNumber));
    setAssigningTable(null);
    setPendingCourtAssignment(null);
    await Promise.all([loadDesk(), loadQueue()]);
  }

  // Return a full standby table to the end of the waiting queue.
  async function emptyTable(tableNumber: number) {
    const table = standbyTables.find((item) => item.tableNumber === tableNumber);
    if (!table || returningTable !== null) return;
    setReturningTable(tableNumber);
    setQueueMessage("");
    try {
      const response = await fetch("/api/queue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "back", playerIds: table.players.map((player) => player.id) }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setQueueMessage(result.error || "Could not move this table back to the Waiting Queue.");
        return;
      }
      await loadQueue();
      setQueueMessage(`${table.players.length} player${table.players.length === 1 ? "" : "s"} moved back to the Waiting Queue.`);
    } catch {
      setQueueMessage("Could not move this table back to the Waiting Queue. Please try again.");
    } finally {
      setReturningTable(null);
    }
  }

  async function cancelReservation(reservationId: string) {
    setCourtActionMessage("");
    try {
      const response = await fetch("/api/reservations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: reservationId, status: "cancelled" }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(result.error ?? "Could not cancel this reservation");
      }
      setCourtActionMessage("Reservation cancelled");
      await loadDesk();
    } catch (error) {
      setCourtActionMessage(error instanceof Error ? error.message : "Could not cancel this reservation");
    }
    setCourtMenuId(null);
  }

  async function copyCourtDetails(court: DeskCourt) {
    const lines = [`Court ${court.id} · ${courtStatusLabel(court)}`];
    if (court.game) {
      lines.push(`Players: ${court.game.players.map((player) => player.playerName).join(", ")}`);
      lines.push(`Shuttlecock: ${court.game.shuttlecockName}`);
    }
    if (court.reservation) {
      lines.push(`Reserved by: ${court.reservation.customerName}`);
      lines.push(`Reservation time: ${formatClockTime(court.reservation.startsAt)}–${formatClockTime(court.reservation.endsAt)}`);
      if (court.reservation.notes) lines.push(`Notes: ${court.reservation.notes}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCourtActionMessage(`Court ${court.id} details copied`);
    } catch {
      setCourtActionMessage("Could not copy — clipboard unavailable");
    }
    setCourtMenuId(null);
    window.setTimeout(() => setCourtActionMessage(""), 2500);
  }

  async function resetSession() {
    if (!window.confirm("Clear the waiting queue? Courts already in play won't be affected.")) return;
    if (resettingSession) return;
    setResettingSession(true);
    setQueueMessage("");
    try {
      if (queue.length) {
        const response = await fetch("/api/queue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", playerIds: queue.map((player) => player.id) }) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          setQueueMessage(result.error || "Could not reset the Waiting Queue.");
          return;
        }
      }
      setSelectedPlayerIds(new Set());
      setSearch("");
      window.localStorage.removeItem("shuttle-queue-state");
      await loadQueue();
      setQueueMessage("Waiting Queue reset successfully.");
    } catch {
      setQueueMessage("Could not reset the Waiting Queue. Please try again.");
    } finally {
      setResettingSession(false);
    }
  }

  async function endOfDay() {
    const activeCourts = courts.filter((court) => court.game);
    if (activeCourts.length) {
      setDayEndMessage(`Finish the active match${activeCourts.length === 1 ? "" : "es"} on Court${activeCourts.length === 1 ? "" : "s"} ${activeCourts.map((court) => court.id).join(", ")} and select each winner before ending the day.`);
      return;
    }
    const confirmText = "This will save today's matches, bills, payments, and activity to History and Reports, remove every player from the Player Directory, then reset the queue, courts, billing, leaderboards, and dashboard totals. Continue?";
    if (!window.confirm(confirmText)) return;

    setEndingDay(true);
    setDayEndMessage("");
    try {
      const closeResponse = await fetch("/api/end-of-day", { method: "POST" });
      const closeResult = await closeResponse.json().catch(() => ({})) as { error?: string; archivedGames?: number };
      if (!closeResponse.ok) throw new Error(closeResult.error || "Could not complete End of day");
      setQueue([]);
      setStandbyTables([]);
      setSelectedPlayerIds(new Set());
      setSearch("");
      setHistory([]);
      setLeaderboard([]);
      window.localStorage.removeItem("shuttle-queue-state");
      await loadDesk();
      refreshStats();
      setDayEndMessage(`Day ended: ${closeResult.archivedGames ?? 0} match${(closeResult.archivedGames ?? 0) === 1 ? "" : "es"} and all billing activity were saved. Live dashboards are ready for the next day.`);
    } catch (error) {
      setDayEndMessage(error instanceof Error ? error.message : "Could not complete End of day.");
    } finally {
      setEndingDay(false);
    }
  }

  const openCourtsForStandby = courts.filter((court) => court.status === "available" && !court.game);
  const pendingAssignmentTable = pendingCourtAssignment
    ? standbyTables.find((table) => table.tableNumber === pendingCourtAssignment.tableNumber) ?? null
    : null;
  const assignmentShuttlecock = SHUTTLECOCKS[assignmentShuttlecockId];
  const assignmentShuttlecockTotal = pendingAssignmentTable
    ? shuttlecockTotalPriceCentavos(assignmentShuttlecockId, pendingAssignmentTable.players.length)
    : 0;
  const standbyWorkspace = (
    <section className="standby-panel" id="standby" aria-label="Standby tables">
      <div className="panel-heading standby-panel-heading">
        <div><p className="section-kicker">Ready for court</p><h2>Standby</h2></div>
        <span className="count-pill">{standbyTables.reduce((total, table) => total + table.players.length, 0)}</span>
      </div>
      <p className="standby-panel-copy">These players are separate from the waiting queue and can be manually assigned to an open court.</p>
      {standbyTables.length === 0 ? (
        <div className="empty-state standby-empty-state"><span>→</span><p>No players on standby</p><small>Select waiting players and move them here.</small></div>
      ) : (
        <div className="standby-list">
          {standbyTables.map((table) => {
            const fullness = table.ready ? "ready" : "partial";
            return (
              <article className={`standby-card standby-${fullness}`} key={table.tableNumber}>
                <div className="standby-card-head"><strong>Table {table.tableNumber}</strong><span>{table.players.length}/4</span></div>
                <div className="standby-players">
                  {table.players.map((player) => (
                    <div className={`standby-player ${playerLevelClass(player.level)}`} key={player.id}>
                      <span>{player.name} <b className="player-level-badge">Level {player.level}</b> <b className="gender-badge">{player.gender === "female" ? "Female" : player.gender === "male" ? "Male" : "—"}</b></span>
                      <div>
                        <button type="button" onClick={() => { setStandbyRemoveError(""); setStandbyPendingRemoval({ tableNumber: table.tableNumber, player }); }}>Move to waiting</button>
                      </div>
                    </div>
                  ))}
                </div>
                {table.ready && <span className="ready-indicator">Ready</span>}
                <div className="standby-actions">
                  <select aria-label={`Assign Table ${table.tableNumber} to a court`} value="" disabled={assigningTable === table.tableNumber || openCourtsForStandby.length === 0} onChange={(event) => { const courtId = Number(event.target.value); setAssignmentShuttlecockId(resolveShuttlecockId(courtId)); setCourtErrors((current) => ({ ...current, [courtId]: "" })); setPendingCourtAssignment({ tableNumber: table.tableNumber, courtId }); }}>
                    <option value="" disabled>{openCourtsForStandby.length ? "Assign to court…" : "No open courts"}</option>
                    {openCourtsForStandby.map((court) => <option key={court.id} value={court.id}>Court {court.id}</option>)}
                  </select>
                  <button type="button" className="empty-table-button" disabled={returningTable !== null} onClick={() => void emptyTable(table.tableNumber)}>{returningTable === table.tableNumber ? "Moving players…" : "Move all back to queue"}</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Red Court Sports Center queue home">
          <span className="brand-logo-frame">
            <img src="/red-court-logo.png" alt="Red Court Sports Center" width={228} height={228} />
          </span>
          <span className="brand-cba-mark"><img src="/cba-logo.png" alt="CBA" width={42} height={42} /></span>
        </a>
        <div className="session-status"><span /> Session live</div>
        <Link className="quiet-button" href="/front-desk">Front desk</Link>
        <Link className="quiet-button" href="/players">Players</Link>
        <Link className="quiet-button" href="/leaderboard">Leaderboards</Link>
        <Link className="quiet-button" href="/reports-activity">Reports &amp; Activity</Link>
        <button className="quiet-button" disabled={endingDay} onClick={endOfDay}>{endingDay ? "Ending day…" : "End of day"}</button>
        <button className="quiet-button" disabled={resettingSession} onClick={() => void resetSession()}>{resettingSession ? "Resetting…" : "Reset session"}</button>
      </header>
      {dayEndMessage && <div className="day-end-message" role="status">{dayEndMessage}</div>}

      <section className="hero" id="top">
        <div>
          <p className="eyebrow">Red Court Sports Center · 9-court rotation</p>
          <h1>Play more.<br />Wait less.</h1>
          <p className="hero-copy">Add players to the queue, choose who moves to standby, then manually assign each table to an open court.</p>
        </div>
        <div className="stats" aria-label="Session summary">
          <div><strong>{queue.length}</strong><span>Waiting</span></div>
          <div><strong>{playingCount}</strong><span>Playing</span></div>
          <div><strong>{courts.filter((court) => court.status === "available").length}</strong><span>Open courts</span></div>
        </div>
      </section>

      <section className="billing-dashboard" aria-label="Billing and game statistics">
        <article><span>Total games</span><strong>{dashboard.totalGames}</strong><small>Completed games</small></article>
        <article>
          <span>
            Total revenue
            <button
              type="button"
              className="revenue-toggle"
              onClick={toggleRevenueVisibility}
              aria-label={revenueHidden ? "Show revenue figures" : "Hide revenue figures"}
              title={revenueHidden ? "Show revenue figures" : "Hide revenue figures"}
            >{revenueHidden ? "Show" : "Hide"}</button>
          </span>
          <strong>{revenueHidden ? "••••••" : formatPeso(dashboard.totalRevenueCentavos)}</strong>
          <small>All shuttlecock charges</small>
        </article>
        <article><span>Most active player</span><strong>{dashboard.mostActivePlayer?.name ?? "—"}</strong><small>{dashboard.mostActivePlayer ? `${dashboard.mostActivePlayer.gamesPlayed} games` : "No games yet"}</small></article>
        <article><span>Most used shuttlecock</span><strong>{dashboard.mostUsedShuttlecock?.name ?? "—"}</strong><small>{dashboard.mostUsedShuttlecock ? `${dashboard.mostUsedShuttlecock.games} games` : "No shuttlecocks logged"}</small></article>
        <article className="today-revenue">
          <span>Today&apos;s revenue</span>
          <strong>{revenueHidden ? "••••••" : formatPeso(dashboard.todayRevenueCentavos)}</strong>
          <small>Manila time</small>
        </article>
        <article><span>Pending payments</span><strong>{revenueHidden ? "••••••" : formatPeso(dashboard.pendingPaymentsCentavos)}</strong><small>{dashboard.pendingPaymentRecords} billing records</small></article>
      </section>

      <section className="queue-stats" aria-label="Queue dashboard statistics">
        <article><span>Available courts</span><strong>{dashboardCounts.available}</strong><small>of {courts.length} courts</small></article>
        <article><span>Reserved courts</span><strong>{dashboardCounts.reserved}</strong><small>booked right now</small></article>
        <article><span>Active matches</span><strong>{dashboardCounts.activeMatches}</strong><small>courts in play</small></article>
        <article><span>Waiting players</span><strong>{queue.length}</strong><small>in the queue</small></article>
        <article className={dashboardCounts.priority > 0 ? "stat-alert" : ""}><span>Priority players</span><strong>{dashboardCounts.priority}</strong><small>waiting over 15 minutes</small></article>
        <article><span>Standby tables ready</span><strong>{dashboardCounts.standbyReady}</strong><small>of {standbyTables.length} tables</small></article>
        <article className={dashboardCounts.finishingSoon > 0 ? "stat-alert" : ""}><span>Finishing soon</span><strong>{dashboardCounts.finishingSoon}</strong><small>courts under 5 min left</small></article>
      </section>

      <section className="queue-overview" id="queue" aria-label="Waiting and standby players">
        <aside className="queue-panel">
          <div className="panel-heading">
            <div><p className="section-kicker">Player queue</p><h2>Up next</h2></div>
            <span className="count-pill">{queue.length}</span>
          </div>

          <button type="button" className="open-player-modal" onClick={() => { setQueueMessage(""); setPlayerAddedMessage(""); setPlayerModalOpen(true); }}>➕ Add Player</button>

          <label className="search-player" htmlFor="player-search">
            <span aria-hidden="true">⌕</span>
            <input
              id="player-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${queue.length} players…`}
              autoComplete="off"
            />
          </label>

          <div className="queue-filter-row">
            <select aria-label="Filter by player level" value={queueLevel} onChange={(event) => setQueueLevel(event.target.value)}><option value="">All levels</option>{["A", "B", "C", "D", "E"].map((level) => <option key={level} value={level}>Level {level}</option>)}</select>
            <select aria-label="Filter by gender" value={queueGender} onChange={(event) => setQueueGender(event.target.value)}><option value="">All genders</option><option value="male">Male</option><option value="female">Female</option></select>
          </div>

          <div className="auto-pair-card">
            <div><strong>Smart Auto Pairing</strong><small>Creates complete groups of 4 and leaves unmatched players waiting.</small></div>
            <select value={pairingMode} onChange={(event) => setPairingMode(event.target.value)}><option value="match_level">Match doubles · balanced level</option><option value="mixed_level">Mixed level</option><option value="mens">Men&apos;s doubles · M+M vs M+M</option><option value="womens">Women&apos;s doubles · F+F vs F+F</option><option value="mixed_doubles">Mixed doubles · M+F vs M+F</option><option value="random">Random</option></select>
            <button type="button" onClick={autoPairPlayers}>Auto Pair Players</button>
          </div>
          {queueMessage && <p className="queue-action-message" role="status">{queueMessage}</p>}

          {selectedPlayerIds.size > 0 && (
            <div className="selection-bar" aria-live="polite">
              <span><strong>{selectedPlayerIds.size}/4</strong> selected for standby</span>
              <div><select aria-label="Change selected player level" defaultValue="" onChange={(event) => { if (event.target.value) void bulkQueueAction("level", event.target.value); }}><option value="" disabled>Change level…</option>{["A","B","C","D","E"].map((level) => <option key={level} value={level}>Level {level}</option>)}</select><button type="button" onClick={() => void bulkQueueAction("remove")}>Remove</button><button type="button" onClick={() => setSelectedPlayerIds(new Set())}>Clear</button></div>
            </div>
          )}

          <div className="queue-list" aria-live="polite">
            {queue.length === 0 ? (
              <div className="empty-state"><span>＋</span><p>No players waiting</p><small>Add someone to start the queue.</small></div>
            ) : visibleQueue.length === 0 ? (
              <div className="empty-state search-empty"><span>⌕</span><p>No matching players</p><small>Try a different name.</small></div>
            ) : visibleQueue.map(({ player, queueIndex }) => {
              const isSelected = selectedPlayerIds.has(player.id);
              const waitedMs = Math.max(0, now - player.joinedAt);
              const remainingMs = Math.max(0, 15 * 60_000 - waitedMs);
              const isPriority = remainingMs === 0;
              return (
                <article
                  className={`player-row queue-detail-row ${playerLevelClass(player.level)} ${isPriority ? "priority-player" : ""} ${queueIndex < 4 ? "next-player" : ""} ${isSelected ? "selected-player" : ""}`}
                  key={player.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={`${isSelected ? "Deselect" : "Select"} ${player.name} for standby`}
                  onClick={() => togglePlayerSelection(player.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      togglePlayerSelection(player.id);
                    }
                  }}
                >
                  <input
                    className="queue-checkbox"
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => togglePlayerSelection(player.id)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`Select ${player.name}`}
                  />
                  <span className="avatar">{initials(player.name)}</span>
                  <div className="queue-player-info"><strong>{isPriority && <span className="priority-warning" title="Waited longer than 15 minutes">!</span>}{player.name} <b className="player-level-badge">Level {player.level}</b><b className="gender-badge">{player.gender === "female" ? "Female" : player.gender === "male" ? "Male" : "—"}</b>{isPriority && <b className="priority-badge">Priority Player</b>}{player.notes && <span className="notes-indicator" title={player.notes}>● Notes</span>}</strong><small>Position {queueIndex + 1} · Waiting {formatQueueMinutes(waitedMs)} · {isPriority ? "Countdown overdue" : `${formatQueueMinutes(remainingMs)} remaining`}</small></div>
                  <div className="queue-quick-actions">
                    <button type="button" onClick={(event) => { event.stopPropagation(); setBillingPlayerId(player.id); }}>View Bill</button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); setProfilePlayer(player); }}>Profile</button>
                    <button type="button" className="danger" onClick={(event) => { event.stopPropagation(); setRemovePlayerError(""); setPlayerPendingRemoval(player); }} aria-label={`Remove ${player.name}`}>×</button>
                  </div>
                </article>
              );
            })}
          </div>
          <button
            type="button"
            className="move-to-standby-button"
            disabled={selectedPlayerIds.size === 0 || movingSelection}
            onClick={() => void moveSelectedToStandby()}
          >{movingSelection ? "Moving players…" : "Move Selected to Standby"} <span>→</span></button>
          {queue.length > 0 && queue.length < 4 && <p className="queue-note">Add {4 - queue.length} more {4 - queue.length === 1 ? "player" : "players"} to fill a doubles match — walk-ins can also start with just 1.</p>}
        </aside>

        {standbyWorkspace}
      </section>

      <section className="courts-panel queue-courts-panel">
          <div className="courts-heading"><div><p className="section-kicker">Live floor · 9 courts</p><h2>Courts</h2></div><p>Start a walk-in with as few as 1 player, or move a live match to any open court.</p></div>

          <div className="court-filter-bar">
            <div className="court-status-filters" role="group" aria-label="Filter courts by status">
              <label><input type="checkbox" checked={courtStatusFilters.has("available")} onChange={() => toggleCourtStatusFilter("available")}/> Available courts</label>
              <label><input type="checkbox" checked={courtStatusFilters.has("reserved")} onChange={() => toggleCourtStatusFilter("reserved")}/> Reserved courts</label>
            </div>
            <div className="court-search-fields">
              <label className="search-player court-search-field" htmlFor="court-number-search">
                <span aria-hidden="true">⌕</span>
                <input id="court-number-search" type="search" inputMode="numeric" placeholder="Search court number…" value={courtNumberQuery} onChange={(event) => setCourtNumberQuery(event.target.value)} autoComplete="off"/>
              </label>
              <label className="search-player court-search-field" htmlFor="court-player-search">
                <span aria-hidden="true">⌕</span>
                <input id="court-player-search" type="search" placeholder="Search player name…" value={courtPlayerQuery} onChange={(event) => setCourtPlayerQuery(event.target.value)} autoComplete="off"/>
              </label>
            </div>
          </div>
          {courtActionMessage && <p className="court-action-message" role="status">{courtActionMessage}</p>}

          {filteredCourts.length === 0 && (
            <div className="empty-state"><span>⌕</span><p>No courts match your filters</p><small>Try clearing the search or status checkboxes.</small></div>
          )}
          <div className="court-grid">
            {filteredCourts.map((court) => {
              const active = Boolean(court.game);
              const shuttlecockId = resolveShuttlecockId(court.id) ?? "";
              const shuttlecock = shuttlecockId ? SHUTTLECOCKS[shuttlecockId] : null;
              const gamePlayers = court.game?.players ?? [];
              const teamSplit = Math.ceil(gamePlayers.length / 2);
              const minutesLeft = minutesUntilReservationEnds(court, now);
              return (
                <article className={`court-card ${active ? "active" : "open"} status-${court.status}`} key={court.id}>
                  <div className="court-topline">
                    <span className="court-number">{String(court.id).padStart(2, "0")}</span>
                    <span className={`court-status status-badge-${court.status}`}><i />{courtStatusLabel(court)}</span>
                  </div>
                  <h3>Court {court.id}</h3>
                  {court.status === "reserved" && !court.game && <span className="reserved-badge">Reserved</span>}
                  {active && minutesLeft !== null && minutesLeft <= 5 && <span className="finishing-badge">Finishing in {minutesLeft} min</span>}
                  {court.game ? (
                    <>
                      <div className="match-facts">
                        <div><span>Game timer</span><strong>{formatTimer(now - court.game.startedAt)}</strong></div>
                        <div>
                          <span>Shuttlecock</span>
                          <select
                            className="active-shuttle-select"
                            value={court.game.shuttlecockId}
                            onChange={(event) => updateShuttlecock(court.id, event.target.value)}
                            aria-label={`Change shuttlecock for Court ${court.id}`}
                          >
                            {Object.values(SHUTTLECOCKS).map((option) => (
                              <option key={option.id} value={option.id}>{option.name}</option>
                            ))}
                            <option value={NO_SHUTTLECOCK.id}>{NO_SHUTTLECOCK.name}</option>
                          </select>
                        </div>
                        <div><span>Cost / player</span><strong>{formatPeso(Math.round(court.game.shuttlecockPriceCentavos / gamePlayers.length))}</strong></div>
                        <div><span>Shuttlecocks used</span><strong>{court.game.shuttlecocksUsed ?? 1}</strong></div>
                        <div><span>Current revenue</span><strong>{formatPeso(court.game.currentRevenueCentavos ?? court.game.shuttlecockPriceCentavos)}</strong></div>
                        <div><span>Betting</span><strong>{court.game.bettingStatus ?? "No bets"}{court.game.bettingCentavos ? ` · ${formatPeso(court.game.bettingCentavos)}` : ""}</strong></div>
                      </div>
                      <div className="matchup">
                        <div className="team">
                          {gamePlayers.slice(0, teamSplit).map((player) => <span className={`avatar ${playerLevelClass(player.playerLevel)}`} key={player.playerId}>{initials(player.playerName)}</span>)}
                          <p>{gamePlayers.slice(0, teamSplit).map((player) => player.playerName.split(" ")[0]).join(" & ")}</p>
                          <small className="team-genders">{gamePlayers.slice(0, teamSplit).map((player) => player.playerGender === "female" ? "Female" : player.playerGender === "male" ? "Male" : "—").join(" · ")}</small>
                        </div>
                        <span className="versus">VS</span>
                        <div className="team">
                          {gamePlayers.slice(teamSplit).map((player) => <span className={`avatar ${playerLevelClass(player.playerLevel)}`} key={player.playerId}>{initials(player.playerName)}</span>)}
                          <p>{gamePlayers.slice(teamSplit).map((player) => player.playerName.split(" ")[0]).join(" & ")}</p>
                          <small className="team-genders">{gamePlayers.slice(teamSplit).map((player) => player.playerGender === "female" ? "Female" : player.playerGender === "male" ? "Male" : "—").join(" · ")}</small>
                        </div>
                      </div>
                      <div className="court-management-buttons"><button type="button" onClick={() => setEditingCourtId(court.id)}>Edit players</button><button type="button" onClick={() => setBettingCourtId(court.id)}>Betting &amp; billing</button></div>
                      <div className="court-actions">
                        <label className="move-control">
                          <span>Move this match</span>
                          <select
                            value=""
                            onChange={(event) => moveMatch(court.id, Number(event.target.value))}
                            aria-label={`Move players from Court ${court.id} to another court`}
                          >
                            <option value="" disabled>Move to court…</option>
                            {courts
                              .filter((destination) => destination.id !== court.id && destination.status === "available")
                              .map((destination) => (
                                <option key={destination.id} value={destination.id}>Court {destination.id}</option>
                              ))}
                          </select>
                        </label>
                        <button
                          className="finish-button"
                          disabled={finishingCourtIds.has(court.id)}
                          onClick={() => setFinishModalCourtId(court.id)}
                        >
                          {finishingCourtIds.has(court.id) ? "Saving…" : "Finish game"}
                        </button>
                      </div>
                      {courtErrors[court.id] && <p className="court-error" role="alert">{courtErrors[court.id]}</p>}
                    </>
                  ) : court.maintenance ? (
                    <div className="open-court">
                      <div className="court-lines"><span /><span /></div>
                      <p>{court.maintenanceNote || "This court is temporarily unavailable."}</p>
                    </div>
                  ) : court.status === "reserved" && court.reservation ? (
                    <div className="open-court reserved-court">
                      <div className="reservation-details">
                        <div><span>Reserved by</span><strong>{court.reservation.customerName}</strong></div>
                        <div><span>Reservation time</span><strong>{formatClockTime(court.reservation.startsAt)}–{formatClockTime(court.reservation.endsAt)}</strong></div>
                        {court.reservation.notes && <div className="reservation-notes"><span>Notes</span><p>{court.reservation.notes}</p></div>}
                      </div>
                      <p>Reserved courts don&apos;t accept queue assignments — check the customer in from Front Desk, or cancel the reservation to free this court.</p>
                    </div>
                  ) : (
                    <div className="open-court">
                      <div className="court-lines"><span /><span /></div>
                      <label className="shuttle-selector">
                        <span>Shuttlecock for this game (required)</span>
                        <select
                          value={shuttlecockId || DEFAULT_SHUTTLECOCK_ID}
                          onChange={(event) => selectShuttlecock(court.id, event.target.value)}
                          aria-label={`Select shuttlecock for Court ${court.id}`}
                          required
                        >
                          {Object.values(SHUTTLECOCKS).map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name} · {formatPeso(option.priceCentavos)}{option.id === "ling-mei-10" ? " / player" : " total"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p>{standbyTables.length ? "Choose this court from a standby table below." : "Waiting for a manually created standby table."}</p>
                      <div className="estimated-cost"><span>Selected shuttlecock</span><strong>{shuttlecock ? `${formatPeso(shuttlecock.priceCentavos)}${shuttlecock.id === "ling-mei-10" ? " / player" : " total"}` : "—"}</strong></div>
                      <a className="standby-jump" href="#standby">Go to standby <span>↑</span></a>
                      {courtErrors[court.id] && <p className="court-error" role="alert">{courtErrors[court.id]}</p>}
                    </div>
                  )}

                  <details className="court-menu" open={courtMenuId === court.id} onToggle={(event) => setCourtMenuId(event.currentTarget.open ? court.id : null)}>
                    <summary aria-label={`More actions for Court ${court.id}`}>Quick actions ⋯</summary>
                    <div className="court-menu-items">
                      {!court.reservation && <a href={`/reservations?court=${court.id}`}>Reserve court</a>}
                      {court.reservation && <button type="button" onClick={() => cancelReservation(court.reservation!.id)}>Cancel reservation</button>}
                      {court.game && <span className="court-menu-static">Current players: {court.game.players.map((player) => player.playerName).join(", ")}</span>}
                      <a href={`/reports?courtId=${court.id}`}>View match history</a>
                      <button type="button" onClick={() => copyCourtDetails(court)}>Copy court details</button>
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
      </section>

      <section className="workspace" style={{ paddingTop: 0 }}>
        <aside className="queue-panel">
          <div className="panel-heading">
            <div><p className="section-kicker">Most played</p><h2>Leaderboard</h2></div>
          </div>
          <div className="queue-list" style={{ marginTop: 16 }}>
            {leaderboard.length === 0 ? (
              <div className="empty-state"><span>#</span><p>No matches yet</p><small>Finish a match to start tracking stats.</small></div>
            ) : (
              leaderboard.map((player, index) => (
                <article className={`player-row ${playerLevelClass(player.level)}`} key={player.id}>
                  <span className="queue-number">{String(index + 1).padStart(2, "0")}</span>
                  <span className="avatar">{initials(player.name)}</span>
                  <div>
                    <strong>{player.name} <b className="player-level-badge">Level {normalizePlayerLevel(player.level)}</b></strong>
                    <small>
                      {player.gamesPlayed} {player.gamesPlayed === 1 ? "game" : "games"} · {formatPeso(player.totalBillCentavos)} total · {formatPeso(player.averageCostPerGameCentavos)} avg
                    </small>
                  </div>
                </article>
              ))
            )}
          </div>
        </aside>

        <section className="courts-panel">
          <div className="courts-heading"><div><p className="section-kicker">Recently finished</p><h2>Match history</h2></div></div>
          <div className="queue-list" style={{ maxHeight: "none" }}>
            {history.length === 0 ? (
              <div className="empty-state"><span>⌕</span><p>No history yet</p><small>Finished matches will show up here.</small></div>
            ) : (
              history.map((match) => (
                <article className="player-row history-preview-row" key={match.id}>
                  <span className="queue-number">Court {match.courtId}</span>
                  <div>
                    <strong>{match.playerNames.join(" & ")}</strong>
                    <small>{match.shuttlecockName} · {formatPeso(match.costPerPlayerCentavos)} each</small>
                  </div>
                  <small>{new Date(match.endedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
                </article>
              ))
            )}
          </div>
        </section>
      </section>

      <footer><p>Red Court Sports Center · Synced for authorized staff devices</p><span>Fair play · First in, first on</span></footer>
      {pendingCourtAssignment && pendingAssignmentTable && <div className="player-modal-backdrop" role="presentation" onMouseDown={(event) => { if (assigningTable === null && event.target === event.currentTarget) setPendingCourtAssignment(null); }}><section className="shuttle-assignment-modal" role="dialog" aria-modal="true" aria-labelledby="shuttle-assignment-title"><div className="player-modal-head"><div><p>Standby Table #{pendingCourtAssignment.tableNumber} → Court {pendingCourtAssignment.courtId}</p><h2 id="shuttle-assignment-title">Select a shuttlecock</h2></div><button type="button" disabled={assigningTable !== null} onClick={() => setPendingCourtAssignment(null)} aria-label="Close shuttlecock selection">×</button></div><p className="shuttle-assignment-help">Choose the shuttlecock for this match before the players leave Standby.</p><div className="shuttle-assignment-players">{pendingAssignmentTable.players.map((player) => <span className={playerLevelClass(player.level)} key={player.id}><b>{initials(player.name)}</b><small>{player.name}</small></span>)}</div><fieldset className="shuttle-assignment-options"><legend>Shuttlecock brand</legend>{Object.values(SHUTTLECOCKS).map((option) => <label className={assignmentShuttlecockId === option.id ? "selected" : ""} key={option.id}><input type="radio" name="assignment-shuttlecock" value={option.id} checked={assignmentShuttlecockId === option.id} disabled={assigningTable !== null} onChange={() => setAssignmentShuttlecockId(option.id)}/><span><strong>{option.name}</strong><small>{formatPeso(option.priceCentavos)}{option.id === "ling-mei-10" ? " per player" : " total per match"}</small></span><b>{assignmentShuttlecockId === option.id ? "✓" : ""}</b></label>)}</fieldset><div className="shuttle-assignment-summary"><span>Selected</span><strong>{assignmentShuttlecock.name}</strong><span>Estimated match total</span><strong>{formatPeso(assignmentShuttlecockTotal)}</strong></div>{courtErrors[pendingCourtAssignment.courtId] && <p className="modal-error" role="alert">{courtErrors[pendingCourtAssignment.courtId]}</p>}<div className="player-modal-actions"><button type="button" className="secondary" disabled={assigningTable !== null} onClick={() => setPendingCourtAssignment(null)}>Cancel</button><button type="button" className="primary" disabled={assigningTable !== null} onClick={() => void assignTableToCourt(pendingCourtAssignment.tableNumber, pendingCourtAssignment.courtId, assignmentShuttlecockId)}>{assigningTable === pendingCourtAssignment.tableNumber ? "Starting match…" : `Assign to Court ${pendingCourtAssignment.courtId}`}</button></div></section></div>}
      <PlayerLevelModal
        open={playerModalOpen}
        draft={newPlayer}
        busy={addingPlayer}
        message={playerAddedMessage ? "" : queueMessage}
        successMessage={playerAddedMessage}
        onChange={setNewPlayer}
        onClose={() => setPlayerModalOpen(false)}
        onSubmit={addPlayer}
      />
      {playerPendingRemoval && <div className="player-modal-backdrop" role="presentation" onMouseDown={(event) => { if (!removingPlayer && event.target === event.currentTarget) setPlayerPendingRemoval(null); }}><section className="remove-player-modal" role="alertdialog" aria-modal="true" aria-labelledby="remove-player-title" aria-describedby="remove-player-description"><div className="remove-player-icon" aria-hidden="true">!</div><h2 id="remove-player-title">Remove player?</h2><p id="remove-player-description">Are you sure you want to remove this person?</p><strong>{playerPendingRemoval.name}</strong><small>This only removes the player from the current Waiting Queue. Their profile and saved history will remain.</small>{removePlayerError && <p className="modal-error" role="alert">{removePlayerError}</p>}<div className="player-modal-actions"><button type="button" className="secondary" disabled={removingPlayer} onClick={() => setPlayerPendingRemoval(null)}>Cancel</button><button type="button" className="remove-confirm-button" disabled={removingPlayer} onClick={() => void removePlayer(playerPendingRemoval.id)}>{removingPlayer ? "Removing…" : "Remove Player"}</button></div></section></div>}
      {standbyPendingRemoval && <div className="player-modal-backdrop" role="presentation" onMouseDown={(event) => { if (!removingStandbyPlayer && event.target === event.currentTarget) setStandbyPendingRemoval(null); }}><section className="remove-player-modal" role="alertdialog" aria-modal="true" aria-labelledby="remove-standby-title" aria-describedby="remove-standby-description"><div className="remove-player-icon" aria-hidden="true">!</div><h2 id="remove-standby-title">Move to Waiting Queue?</h2><p id="remove-standby-description">Are you sure you want to remove this player from standby?</p><strong>{standbyPendingRemoval.player.name}</strong><small>They will leave Standby Table #{standbyPendingRemoval.tableNumber} and return to the Waiting Queue. Their profile and saved history will remain.</small>{standbyRemoveError && <p className="modal-error" role="alert">{standbyRemoveError}</p>}<div className="player-modal-actions"><button type="button" className="secondary" disabled={removingStandbyPlayer} onClick={() => setStandbyPendingRemoval(null)}>Cancel</button><button type="button" className="primary" disabled={removingStandbyPlayer} onClick={() => void removeStandbyPlayer(standbyPendingRemoval.tableNumber, standbyPendingRemoval.player.id)}>{removingStandbyPlayer ? "Moving…" : "Move to Waiting Queue"}</button></div></section></div>}
      {profilePlayer && <div className="player-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setProfilePlayer(null)}><section className="queue-profile-modal" role="dialog" aria-modal="true"><div className="player-modal-head"><div><p>Queue profile</p><h2>{profilePlayer.name}</h2></div><button onClick={() => setProfilePlayer(null)} aria-label="Close profile">×</button></div><div className={`profile-level-card ${playerLevelClass(profilePlayer.level)}`}><span className="avatar">{initials(profilePlayer.name)}</span><div><strong>Level {profilePlayer.level} · {profilePlayer.gender === "female" ? "Female" : "Male"}</strong><small>Current queue position {orderedQueue.findIndex((player) => player.id === profilePlayer.id) + 1}</small></div></div><dl><div><dt>Waiting time</dt><dd>{formatQueueMinutes(now - profilePlayer.joinedAt)}</dd></div><div><dt>Priority</dt><dd>{now - profilePlayer.joinedAt >= 15 * 60_000 ? "Yes" : "Not yet"}</dd></div></dl><label className="profile-notes">Queue notes<textarea value={profilePlayer.notes ?? ""} onChange={(event) => setProfilePlayer({ ...profilePlayer, notes: event.target.value })}/><button onClick={() => savePlayerNotes(profilePlayer)}>Save notes</button></label><button className="open-player-modal" onClick={() => { setBillingPlayerId(profilePlayer.id); setProfilePlayer(null); }}>View Bill</button></section></div>}
      {billingPlayerId && <PlayerBillingModal playerId={billingPlayerId} onClose={() => setBillingPlayerId(null)} onChanged={updateQueueBilling}/>} 
      {editingCourtId && courts.find((court) => court.id === editingCourtId)?.game && <CourtLineupModal game={courts.find((court) => court.id === editingCourtId)!.game!} waiting={[...orderedQueue.map((player) => ({ ...player, source: "waiting" as const })), ...standbyTables.flatMap((table) => table.players.map((player) => ({ ...player, source: "standby" as const })))]} onClose={() => setEditingCourtId(null)} onSaved={async () => { await Promise.all([loadDesk(), loadQueue()]); setEditingCourtId(null); }}/>} 
      {bettingCourtId && courts.find((court) => court.id === bettingCourtId)?.game && <BettingModal game={courts.find((court) => court.id === bettingCourtId)!.game!} onClose={() => setBettingCourtId(null)}/>} 
      {finishModalCourtId && courts.find((court) => court.id === finishModalCourtId)?.game && <MatchFinishModal game={courts.find((court) => court.id === finishModalCourtId)!.game!} onClose={() => setFinishModalCourtId(null)} onFinished={(winner, notes) => finishMatch(finishModalCourtId, winner, notes)}/>} 
    </main>
  );
}
