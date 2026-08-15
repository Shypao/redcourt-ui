"use client";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { formatPeso } from "../../lib/shuttlecocks";
import { calculateReservationFeeCentavos, reservationDurationMinutes } from "../../lib/reservations";
import { CalendarView, CourtData, DaySchedule, manilaDayKey, manilaDayStart, MonthCalendar, ReservationData, reservationTone, shiftDay, WeekCalendar } from "./components";

const emptyForm = { id: "", customerName: "", contact: "", date: "", startTime: "09:00", endTime: "10:00", courtId: "", playerCount: "4", reservationType: "court", notes: "", paymentMethod: "unpaid", paymentStatus: "unpaid", totalFee: "", paidAmount: "0", status: "pending", queueGender: "", queueLevel: "C" };
function formatTime(timestamp: number) { return new Date(timestamp).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }); }
function formatDate(dayKey: string) { return new Date(manilaDayStart(dayKey) + 12 * 60 * 60_000).toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }); }
function timestampFromInputs(date: string, time: string) { const [year, month, day] = date.split("-").map(Number); const [hour, minute] = time.split(":").map(Number); return Date.UTC(year, month - 1, day, hour - 8, minute); }
function inputTime(timestamp: number) { const shifted = new Date(timestamp + 8 * 60 * 60_000); return `${String(shifted.getUTCHours()).padStart(2, "0")}:${String(shifted.getUTCMinutes()).padStart(2, "0")}`; }
function statusLabel(value: string) { return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function paymentLabel(value: string) { return value === "gcash" ? "GCash" : statusLabel(value); }

export default function ReservationsPage() {
  const [reservations, setReservations] = useState<ReservationData[]>([]);
  const [courts, setCourts] = useState<CourtData[]>([]);
  const [selectedDay, setSelectedDay] = useState("");
  const [view, setView] = useState<CalendarView>("month");
  const [form, setForm] = useState(emptyForm);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [courtFilter, setCourtFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [quickFilter, setQuickFilter] = useState("today");
  const [sheetConfig, setSheetConfig] = useState<{ configured: boolean; formUrl: string | null }>({ configured: false, formUrl: null });
  const [autoSync, setAutoSync] = useState(false);

  const load = useCallback(async (day = selectedDay) => {
    if (!day) return;
    const monthStart = manilaDayStart(`${day.slice(0, 7)}-01`);
    const from = monthStart - 7 * 24 * 60 * 60_000;
    const to = new Date(monthStart + 40 * 24 * 60 * 60_000).getTime();
    const [reservationResponse, deskResponse] = await Promise.all([
      fetch(`/api/reservations?from=${from}&to=${to}&limit=1000`),
      fetch("/api/front-desk"),
    ]);
    if (reservationResponse.ok) setReservations(await reservationResponse.json());
    if (deskResponse.ok) { const desk = await deskResponse.json(); setCourts(desk.courts); }
  }, [selectedDay]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const today = manilaDayKey(Date.now());
      setSelectedDay(today);
      const prefillCourt = new URLSearchParams(window.location.search).get("court");
      if (prefillCourt) setForm((current) => ({ ...current, courtId: prefillCourt }));
      void fetch("/api/reservations/sync").then((response) => response.ok ? response.json() : null).then((config) => { if (config) setSheetConfig(config); });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => { if (!selectedDay) return; const timer = window.setTimeout(() => void load(selectedDay), 0); return () => window.clearTimeout(timer); }, [selectedDay, load]);
  useEffect(() => { if (!autoSync || !sheetConfig.configured) return; const timer = window.setInterval(() => void syncSheets(true), 5 * 60_000); return () => window.clearInterval(timer); });

  async function api(url: string, method: string, body: unknown, success: string) {
    setBusy(success); setMessage("");
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    setBusy("");
    if (!response.ok) { setMessage(result.error ?? "Something went wrong"); return false; }
    setMessage(success); await load(); return true;
  }

  async function syncSheets(silent = false) {
    setBusy("Syncing Google Sheets");
    const response = await fetch("/api/reservations/sync", { method: "POST" });
    const result = await response.json().catch(() => ({}));
    setBusy("");
    if (!response.ok) { if (!silent) setMessage(result.error ?? "Google Sheets sync failed"); return; }
    if (!silent) setMessage(`Google Sheets synced: ${result.imported} imported, ${result.conflicts} conflicts, ${result.skipped} skipped`);
    await load();
  }

  function openCreate(courtId: number | null, startsAt?: number) {
    const start = startsAt ?? timestampFromInputs(selectedDay, "09:00");
    const end = start + 60 * 60_000;
    const total = calculateReservationFeeCentavos(start, end);
    setForm({ ...emptyForm, date: manilaDayKey(start), startTime: inputTime(start), endTime: inputTime(end), courtId: courtId ? String(courtId) : "", totalFee: String(total / 100) });
    setModalOpen(true);
  }

  function openReservation(item: ReservationData) {
    setForm({ id: item.id, customerName: item.customerName, contact: item.contact ?? "", date: manilaDayKey(item.startsAt), startTime: inputTime(item.startsAt), endTime: inputTime(item.endsAt), courtId: item.courtId ? String(item.courtId) : "", playerCount: String(item.playerCount), reservationType: item.reservationType || "court", notes: item.notes ?? "", paymentMethod: item.paymentMethod || "unpaid", paymentStatus: item.paymentStatus || "unpaid", totalFee: String(item.totalFeeCentavos / 100), paidAmount: String(item.paidAmountCentavos / 100), status: item.status, queueGender: "", queueLevel: "C" });
    setModalOpen(true);
  }

  function updateFormTime(field: "startTime" | "endTime", value: string) {
    const next = { ...form, [field]: value };
    const start = timestampFromInputs(next.date, next.startTime);
    const end = timestampFromInputs(next.date, next.endTime);
    setForm({ ...next, totalFee: Number.isFinite(start) && end > start ? String(calculateReservationFeeCentavos(start, end) / 100) : next.totalFee });
  }

  async function saveReservation(event: FormEvent) {
    event.preventDefault();
    const startsAt = timestampFromInputs(form.date, form.startTime);
    const endsAt = timestampFromInputs(form.date, form.endTime);
    const totalFeeCentavos = Math.round(Number(form.totalFee) * 100);
    const paidAmountCentavos = Math.round(Number(form.paidAmount) * 100);
    const payload = { ...form, startsAt, endsAt, courtId: form.courtId || null, playerCount: Number(form.playerCount), totalFeeCentavos, paidAmountCentavos };
    const ok = await api("/api/reservations", form.id ? "PATCH" : "POST", payload, form.id ? "Reservation updated" : "Reservation created");
    if (ok) { setModalOpen(false); setForm(emptyForm); }
  }

  async function patchReservation(id: string, changes: Record<string, unknown>, success: string) {
    const ok = await api("/api/reservations", "PATCH", { id, ...changes }, success);
    if (ok) { const updated = reservations.find((item) => item.id === id); if (updated && modalOpen) openReservation({ ...updated, ...changes } as ReservationData); }
  }

  async function moveReservation(id: string, courtId: number, startsAt: number) {
    const item = reservations.find((reservation) => reservation.id === id);
    if (!item) return;
    const duration = item.endsAt - item.startsAt;
    await patchReservation(id, { courtId, startsAt, endsAt: startsAt + duration }, `${item.customerName} moved to Court ${courtId}`);
  }

  async function resizeReservation(id: string, endsAt: number) {
    const item = reservations.find((reservation) => reservation.id === id);
    if (!item || endsAt <= item.startsAt) { setMessage("A reservation must be at least 30 minutes"); return; }
    await patchReservation(id, { endsAt, totalFeeCentavos: calculateReservationFeeCentavos(item.startsAt, endsAt) }, `${item.customerName}'s reservation resized`);
  }

  function shiftReservationEnd(minutes: number) {
    const start = timestampFromInputs(form.date, form.startTime);
    const end = timestampFromInputs(form.date, form.endTime) + minutes * 60_000;
    if (end <= start) return;
    setForm({ ...form, endTime: inputTime(end), totalFee: String(calculateReservationFeeCentavos(start, end) / 100) });
  }

  async function addToQueue(destination: "queue" | "standby") {
    if (busy) return;
    if (!form.queueGender) {
      setMessage("Please select Male or Female before adding this customer to the queue.");
      return;
    }
    const destinationLabel = destination === "queue" ? "Waiting Queue" : "Standby";
    setBusy(`Adding to ${destinationLabel}`);
    setMessage("");
    try {
      const response = await fetch("/api/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.customerName, gender: form.queueGender, level: form.queueLevel, reservationId: form.id || null, notes: form.notes || null }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(result.error ?? "Could not add this customer to the queue.");
        return;
      }
      if (destination === "standby") {
        const playerId = String(result.id ?? "");
        if (!playerId) {
          setMessage(`${form.customerName} was checked in, but the queue did not return a player identity.`);
          return;
        }
        const queueResponse = await fetch("/api/queue");
        const queueState = queueResponse.ok ? await queueResponse.json() as { standbyTables?: { tableNumber: number }[] } : { standbyTables: [] };
        const tableNumber = (queueState.standbyTables ?? []).reduce((max, table) => Math.max(max, table.tableNumber), 0) + 1;
        const standbyResponse = await fetch("/api/queue", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "standby", playerIds: [playerId], tableNumber }),
        });
        if (!standbyResponse.ok) {
          setMessage(`${form.customerName} was added to the Waiting Queue, but could not be moved to Standby.`);
          return;
        }
      }
      setMessage(`${form.customerName} added to ${destinationLabel}`);
    } catch {
      setMessage(`Could not add ${form.customerName} to ${destinationLabel}. Please try again.`);
    } finally {
      setBusy("");
    }
  }

  function navigate(amount: number) {
    if (view === "month") {
      const [year, month] = selectedDay.split("-").map(Number);
      const next = new Date(Date.UTC(year, month - 1 + amount, 1));
      setSelectedDay(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-01`);
    } else setSelectedDay(shiftDay(selectedDay, amount * (view === "week" ? 7 : 1)));
  }

  const dayReservations = useMemo(() => reservations.filter((item) => manilaDayKey(item.startsAt) === selectedDay), [reservations, selectedDay]);
  const summary = useMemo(() => {
    const active = dayReservations.filter((item) => !["cancelled", "no_show"].includes(item.status));
    const reservedCourts = new Set(active.map((item) => item.courtId).filter(Boolean)).size;
    return {
      total: active.length,
      reservedCourts,
      available: Math.max(0, courts.filter((court) => !court.maintenance).length - reservedCourts),
      ongoing: active.filter((item) => ["checked_in", "playing"].includes(item.status)).length,
      revenue: active.reduce((sum, item) => sum + item.paidAmountCentavos, 0),
      cash: active.filter((item) => item.paymentMethod === "cash").reduce((sum, item) => sum + item.paidAmountCentavos, 0),
      gcash: active.filter((item) => item.paymentMethod === "gcash").reduce((sum, item) => sum + item.paidAmountCentavos, 0),
      pending: active.reduce((sum, item) => sum + Math.max(0, item.totalFeeCentavos - item.paidAmountCentavos), 0),
      cancelled: dayReservations.filter((item) => ["cancelled", "no_show"].includes(item.status)).length,
    };
  }, [dayReservations, courts]);

  const tableReservations = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const today = manilaDayKey(Date.now());
    return reservations.filter((item) => {
      const day = manilaDayKey(item.startsAt);
      if (quickFilter === "today" && day !== today) return false;
      if (quickFilter === "tomorrow" && day !== shiftDay(today, 1)) return false;
      if (quickFilter === "week" && (item.startsAt < manilaDayStart(today) || item.startsAt >= manilaDayStart(today) + 7 * 24 * 60 * 60_000)) return false;
      if (quickFilter === "month" && day.slice(0, 7) !== today.slice(0, 7)) return false;
      if (quickFilter === "custom" && day !== selectedDay) return false;
      if (courtFilter && item.courtId !== Number(courtFilter)) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      if (paymentFilter && item.paymentStatus !== paymentFilter) return false;
      if (query && !`${item.customerName} ${item.contact ?? ""} ${item.courtId ?? ""}`.toLocaleLowerCase().includes(query)) return false;
      return true;
    }).sort((a, b) => a.startsAt - b.startsAt);
  }, [reservations, quickFilter, courtFilter, statusFilter, paymentFilter, search, selectedDay]);

  if (!selectedDay) return <main className="desk-shell reservation-dashboard-shell"><p className="reservation-loading">Loading reservations…</p></main>;

  return <main className="desk-shell reservation-dashboard-shell">
    <header className="desk-topbar"><Link href="/" className="desk-brand"><Image src="/red-court-logo.png" alt="Red Court" width={54} height={54}/><div><strong>RedCourt</strong><span>Reservation Center</span></div></Link><nav><Link href="/">Queue</Link><Link href="/front-desk">Front Desk</Link><Link href="/reports">Reports</Link><Link href="/history">History</Link></nav><button className="primary-action reservation-create-top" onClick={() => openCreate(null)}>+ New reservation</button></header>

    <section className="desk-heading reservation-heading"><div><p>Calendar &amp; court availability</p><h1>Reservations</h1><span>{formatDate(selectedDay)}</span></div><div className="reservation-heading-actions">{sheetConfig.formUrl && <a href={sheetConfig.formUrl} target="_blank" rel="noreferrer">Open customer form</a>}<button disabled={Boolean(busy) || !sheetConfig.configured} onClick={() => void syncSheets()}>{busy === "Syncing Google Sheets" ? "Syncing…" : "Sync Google Sheets"}</button><label><input type="checkbox" checked={autoSync} disabled={!sheetConfig.configured} onChange={(event) => setAutoSync(event.target.checked)}/> Auto sync</label></div></section>
    {!sheetConfig.configured && <section className="sheets-setup-note"><strong>Google Sheets ready</strong><span>Add the published CSV and Google Form URLs from <code>.env.example</code> to enable live imports. Imported rows arrive as Pending for approval.</span></section>}
    {message && <div className={`desk-message ${/wrong|invalid|conflict|failed|configured/i.test(message) ? "error" : ""}`} role="status">{message}</div>}

    <section className="reservation-summary-grid">
      <article><span>Reservations today</span><strong>{summary.total}</strong><small>{summary.ongoing} checked in / ongoing</small></article><article><span>Available courts</span><strong>{summary.available}</strong><small>{summary.reservedCourts} reserved</small></article><article><span>Today&apos;s revenue</span><strong>{formatPeso(summary.revenue)}</strong><small>Paid amounts received</small></article><article><span>Cash</span><strong>{formatPeso(summary.cash)}</strong><small>Today</small></article><article><span>GCash</span><strong>{formatPeso(summary.gcash)}</strong><small>Today</small></article><article><span>Pending payments</span><strong>{formatPeso(summary.pending)}</strong><small>Remaining balance</small></article><article><span>Cancelled</span><strong>{summary.cancelled}</strong><small>Cancelled / no-show</small></article><article><span>Occupied courts</span><strong>{summary.reservedCourts}</strong><small>Reserved today</small></article>
    </section>

    <section className="reservation-calendar-card">
      <div className="calendar-toolbar"><div className="calendar-nav"><button onClick={() => navigate(-1)} aria-label="Previous period">←</button><button onClick={() => setSelectedDay(manilaDayKey(Date.now()))}>Today</button><button onClick={() => navigate(1)} aria-label="Next period">→</button><strong>{view === "month" ? new Date(manilaDayStart(selectedDay) + 12 * 60 * 60_000).toLocaleDateString("en-PH", { month: "long", year: "numeric", timeZone: "Asia/Manila" }) : formatDate(selectedDay)}</strong></div><div className="calendar-view-tabs">{(["month", "week", "day"] as CalendarView[]).map((item) => <button className={view === item ? "active" : ""} onClick={() => setView(item)} key={item}>{statusLabel(item)}</button>)}</div></div>
      <div className="reservation-legend"><span className="paid">Paid</span><span className="reserved">Reserved</span><span className="ongoing">Ongoing</span><span className="checked-in">Checked in</span><span className="completed">Finished</span><span className="cancelled">Cancelled</span><span className="maintenance">Maintenance</span></div>
      {view === "month" && <MonthCalendar selectedDay={selectedDay} reservations={reservations} courts={courts} onSelectDay={(day) => { setSelectedDay(day); setView("day"); }}/>} 
      {view === "week" && <WeekCalendar selectedDay={selectedDay} reservations={reservations} onSelectDay={(day) => { setSelectedDay(day); setView("day"); }} onOpenReservation={openReservation}/>} 
      {view === "day" && <DaySchedule selectedDay={selectedDay} reservations={reservations} courts={courts} onCreate={openCreate} onOpenReservation={openReservation} onMove={(id, courtId, startsAt) => void moveReservation(id, courtId, startsAt)} onResize={(id, endsAt) => void resizeReservation(id, endsAt)}/>} 
    </section>

    <section className="reservation-table-card">
      <div className="reservation-table-heading"><div><p>Google Sheets-style summary</p><h2>Reservation register</h2></div><div className="reservation-quick-filters">{[["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "This week"], ["month", "This month"], ["custom", "Selected date"]].map(([value, label]) => <button className={quickFilter === value ? "active" : ""} onClick={() => setQuickFilter(value)} key={value}>{label}</button>)}</div></div>
      <div className="reservation-table-filters"><input type="search" placeholder="Search name, contact, or court…" value={search} onChange={(event) => setSearch(event.target.value)}/><select value={courtFilter} onChange={(event) => setCourtFilter(event.target.value)}><option value="">All courts</option>{Array.from({ length: 9 }, (_, index) => <option value={index + 1} key={index}>Court {index + 1}</option>)}</select><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{["pending", "confirmed", "checked_in", "playing", "completed", "cancelled", "no_show"].map((item) => <option value={item} key={item}>{statusLabel(item)}</option>)}</select><select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}><option value="">All payments</option>{["unpaid", "partial", "paid"].map((item) => <option value={item} key={item}>{statusLabel(item)}</option>)}</select></div>
      <div className="reservation-register"><table><thead><tr><th>Customer</th><th>Court</th><th>Hours</th><th>Payment</th><th>Total fee</th><th>Paid</th><th>Balance</th><th>Date</th><th>Time</th><th>Status</th><th>Notes</th><th>Actions</th></tr></thead><tbody>{tableReservations.map((item) => <tr key={item.id}><td><strong>{item.customerName}</strong><small>{item.contact || "No contact"}{item.source === "google_sheets" ? " · Sheets" : ""}</small></td><td>{item.courtId ? `Court ${item.courtId}` : <span className="conflict-text">Unassigned</span>}</td><td>{(reservationDurationMinutes(item.startsAt, item.endsAt) / 60).toFixed(1)}</td><td>{paymentLabel(item.paymentMethod)}<small>{statusLabel(item.paymentStatus)}</small></td><td>{formatPeso(item.totalFeeCentavos)}</td><td>{formatPeso(item.paidAmountCentavos)}</td><td><strong>{formatPeso(Math.max(0, item.totalFeeCentavos - item.paidAmountCentavos))}</strong></td><td>{manilaDayKey(item.startsAt)}</td><td>{formatTime(item.startsAt)}–{formatTime(item.endsAt)}</td><td><span className={`reservation-status ${item.status}`}>{statusLabel(item.status)}</span></td><td>{item.notes || "—"}</td><td><div className="row-actions"><button onClick={() => openReservation(item)}>Open</button>{item.status === "pending" && <button onClick={() => void patchReservation(item.id, { status: "confirmed" }, "Reservation approved")}>Approve</button>}{item.source === "google_sheets" && item.status === "pending" && <button onClick={() => void patchReservation(item.id, { status: "cancelled" }, "Reservation rejected")}>Reject</button>}</div></td></tr>)}{!tableReservations.length && <tr><td colSpan={12} className="report-empty">No reservations match these filters.</td></tr>}</tbody></table></div>
    </section>

    {modalOpen && <div className="reservation-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><section className="reservation-modal" role="dialog" aria-modal="true" aria-labelledby="reservation-modal-title"><header><div><p>{form.id ? "Manage reservation" : "New reservation"}</p><h2 id="reservation-modal-title">{form.id ? form.customerName : "Create reservation"}</h2></div><button onClick={() => setModalOpen(false)} aria-label="Close">×</button></header><form onSubmit={saveReservation}>
      <div className="modal-form-grid"><label>Customer name<input required value={form.customerName} onChange={(event) => setForm({ ...form, customerName: event.target.value })}/></label><label>Contact number<input value={form.contact} onChange={(event) => setForm({ ...form, contact: event.target.value })}/></label><label>Reservation date<input required type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })}/></label><label>Court<select required value={form.courtId} onChange={(event) => setForm({ ...form, courtId: event.target.value })}><option value="">Assign later</option>{courts.map((court) => <option disabled={court.maintenance} value={court.id} key={court.id}>Court {court.number}{court.maintenance ? " · Closed" : ""}</option>)}</select></label><label>Start time<input required type="time" step="1800" value={form.startTime} onChange={(event) => updateFormTime("startTime", event.target.value)}/></label><label>End time<input required type="time" step="1800" value={form.endTime} onChange={(event) => updateFormTime("endTime", event.target.value)}/></label><label>Number of players<input required min="1" max="8" type="number" value={form.playerCount} onChange={(event) => setForm({ ...form, playerCount: event.target.value })}/></label><label>Reservation type<select value={form.reservationType} onChange={(event) => setForm({ ...form, reservationType: event.target.value })}><option value="court">Court reservation</option><option value="event">Event</option><option value="training">Training</option></select></label><label>Payment method<select value={form.paymentMethod} onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}><option value="unpaid">Not selected</option><option value="cash">Cash</option><option value="gcash">GCash</option><option value="bank">Bank transfer</option></select></label><label>Payment status<select value={form.paymentStatus} onChange={(event) => setForm({ ...form, paymentStatus: event.target.value })}><option value="unpaid">Unpaid</option><option value="partial">Partial</option><option value="paid">Paid</option></select></label><label>Total amount (₱)<input required min="0" step="0.01" type="number" value={form.totalFee} onChange={(event) => setForm({ ...form, totalFee: event.target.value })}/></label><label>Paid amount (₱)<input required min="0" step="0.01" type="number" value={form.paidAmount} onChange={(event) => setForm({ ...form, paidAmount: event.target.value })}/></label><label>Reservation status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{["pending", "confirmed", "checked_in", "playing", "completed", "cancelled", "no_show"].map((item) => <option value={item} key={item}>{statusLabel(item)}</option>)}</select></label>{form.id && <><label>Queue player gender<select value={form.queueGender} onChange={(event) => setForm({ ...form, queueGender: event.target.value })}><option value="">Select gender…</option><option value="male">Male</option><option value="female">Female</option></select></label><label>Queue player level<select value={form.queueLevel} onChange={(event) => setForm({ ...form, queueLevel: event.target.value })}>{["A", "B", "C", "D", "E"].map((level) => <option value={level} key={level}>Level {level}</option>)}</select></label></>}<label className="modal-notes">Notes<textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })}/></label></div>
      <div className="reservation-calculation"><span>Duration <strong>{form.date ? `${(reservationDurationMinutes(timestampFromInputs(form.date, form.startTime), timestampFromInputs(form.date, form.endTime)) / 60).toFixed(1)} hours` : "—"}</strong></span><span>Balance <strong>{formatPeso(Math.max(0, Math.round((Number(form.totalFee) - Number(form.paidAmount)) * 100)))}</strong></span><span>Color <strong className={`tone-preview ${form.id ? reservationTone(reservations.find((item) => item.id === form.id) ?? ({ ...form, paymentStatus: form.paymentStatus } as unknown as ReservationData)) : "reserved"}`}>{form.paymentStatus === "paid" ? "Paid" : statusLabel(form.status)}</strong></span></div>
      {form.id && <div className="reservation-modal-actions"><button type="button" onClick={() => shiftReservationEnd(30)}>Extend +30m</button><button type="button" onClick={() => shiftReservationEnd(-30)}>Shorten −30m</button><button type="button" onClick={() => setForm({ ...form, paymentStatus: "paid", paidAmount: form.totalFee })}>Mark paid</button><button type="button" onClick={() => setForm({ ...form, status: "checked_in" })}>Check in</button><button type="button" onClick={() => setForm({ ...form, status: "completed" })}>Check out</button><button type="button" disabled={Boolean(busy)} onClick={() => void addToQueue("queue")}>Add to Waiting</button><button type="button" disabled={Boolean(busy)} onClick={() => void addToQueue("standby")}>Add to Standby</button><button type="button" className="danger" onClick={() => setForm({ ...form, status: "cancelled" })}>Cancel reservation</button></div>}
      <footer><button type="button" className="secondary-action" onClick={() => setModalOpen(false)}>Close</button><button className="primary-action" disabled={Boolean(busy)}>{busy ? "Saving…" : form.id ? "Save changes" : "Create reservation"}</button></footer>
    </form></section></div>}
  </main>;
}
