"use client";

import { formatPeso } from "../../lib/shuttlecocks";

export type ReservationData = {
  id: string;
  startsAt: number;
  endsAt: number;
  courtId: number | null;
  customerPlayerId: string;
  customerName: string;
  contact: string | null;
  playerCount: number;
  status: string;
  notes: string | null;
  reservationType: string;
  paymentMethod: string;
  paymentStatus: string;
  totalFeeCentavos: number;
  paidAmountCentavos: number;
  source: string;
};

export type CourtData = { id: number; number: number; name?: string | null; maintenance: boolean };
export type CalendarView = "month" | "week" | "day";

const HALF_HOUR = 30 * 60_000;
const OPENING_HOUR = 8;
const CLOSING_HOUR = 23;
const SLOT_COUNT = (CLOSING_HOUR - OPENING_HOUR) * 2;

export function manilaDayKey(timestamp: number) {
  return new Date(timestamp).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

export function manilaDayStart(dayKey: string) {
  const [year, month, day] = dayKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day, -8, 0, 0, 0);
}

export function shiftDay(dayKey: string, amount: number) {
  return manilaDayKey(manilaDayStart(dayKey) + amount * 24 * 60 * 60_000 + 12 * 60 * 60_000);
}

function timeLabel(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
}

function dateLabel(dayKey: string, options?: Intl.DateTimeFormatOptions) {
  return new Date(manilaDayStart(dayKey) + 12 * 60 * 60_000).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", ...options });
}

export function reservationTone(reservation: ReservationData) {
  if (["cancelled", "no_show"].includes(reservation.status)) return "cancelled";
  if (reservation.status === "completed") return "completed";
  if (reservation.status === "playing") return "ongoing";
  if (reservation.status === "checked_in") return "checked-in";
  if (reservation.paymentStatus === "paid") return "paid";
  return "reserved";
}

function availabilityTone(count: number, closed: boolean) {
  if (closed) return "closed";
  if (count >= 9) return "full";
  if (count >= 7) return "nearly";
  if (count >= 4) return "partial";
  return "available";
}

export function MonthCalendar({ selectedDay, reservations, courts, onSelectDay }: { selectedDay: string; reservations: ReservationData[]; courts: CourtData[]; onSelectDay: (day: string) => void }) {
  const [year, month] = selectedDay.split("-").map(Number);
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const weekday = new Date(manilaDayStart(first) + 12 * 60 * 60_000).getUTCDay();
  const gridStart = shiftDay(first, -weekday);
  const days = Array.from({ length: 42 }, (_, index) => shiftDay(gridStart, index));
  const active = reservations.filter((item) => !["cancelled", "no_show"].includes(item.status));
  return <div className="reservation-month-calendar">
    <div className="calendar-weekdays">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}</div>
    <div className="calendar-month-grid">{days.map((day) => {
      const dayReservations = active.filter((item) => manilaDayKey(item.startsAt) === day);
      const courtsBooked = new Set(dayReservations.map((item) => item.courtId).filter(Boolean)).size;
      const revenue = dayReservations.reduce((sum, item) => sum + item.paidAmountCentavos, 0);
      const closed = courts.length > 0 && courts.every((court) => court.maintenance);
      const tone = availabilityTone(courtsBooked, closed);
      return <button type="button" className={`${day.slice(0, 7) === selectedDay.slice(0, 7) ? "current-month" : "outside-month"} ${day === selectedDay ? "selected" : ""}`} key={day} onClick={() => onSelectDay(day)}>
        <span className="month-day-number">{Number(day.slice(-2))}</span>
        <span className={`availability-dot ${tone}`} />
        <strong>{dayReservations.length} reservation{dayReservations.length === 1 ? "" : "s"}</strong>
        <small>{courtsBooked} courts · {formatPeso(revenue)}</small>
      </button>;
    })}</div>
  </div>;
}

export function WeekCalendar({ selectedDay, reservations, onSelectDay, onOpenReservation }: { selectedDay: string; reservations: ReservationData[]; onSelectDay: (day: string) => void; onOpenReservation: (item: ReservationData) => void }) {
  const selectedStart = manilaDayStart(selectedDay);
  const weekday = new Date(selectedStart + 12 * 60 * 60_000).getUTCDay();
  const weekStart = shiftDay(selectedDay, -weekday);
  return <div className="reservation-week-grid">{Array.from({ length: 7 }, (_, index) => shiftDay(weekStart, index)).map((day) => {
    const dayReservations = reservations.filter((item) => manilaDayKey(item.startsAt) === day && !["cancelled", "no_show"].includes(item.status));
    const courtsBooked = new Set(dayReservations.map((item) => item.courtId).filter(Boolean)).size;
    return <article className={day === selectedDay ? "selected" : ""} key={day}>
      <button className="week-day-heading" onClick={() => onSelectDay(day)}><span>{dateLabel(day, { weekday: "short" })}</span><strong>{dateLabel(day, { month: "short", day: "numeric" })}</strong><small>{dayReservations.length} reservations · {9 - courtsBooked} courts open</small></button>
      <div className="week-reservations">{dayReservations.length ? dayReservations.map((item) => <button className={`week-reservation ${reservationTone(item)}`} key={item.id} onClick={() => onOpenReservation(item)}><strong>{timeLabel(item.startsAt)} · {item.customerName}</strong><span>{item.courtId ? `Court ${item.courtId}` : "Court pending"}</span><small>{formatPeso(item.totalFeeCentavos)}</small></button>) : <p>No reservations</p>}</div>
      <footer>{formatPeso(dayReservations.reduce((sum, item) => sum + item.paidAmountCentavos, 0))} received</footer>
    </article>;
  })}</div>;
}

export function DaySchedule({ selectedDay, reservations, courts, onCreate, onOpenReservation, onMove, onResize }: { selectedDay: string; reservations: ReservationData[]; courts: CourtData[]; onCreate: (courtId: number, startsAt: number) => void; onOpenReservation: (item: ReservationData) => void; onMove: (id: string, courtId: number, startsAt: number) => void; onResize: (id: string, endsAt: number) => void }) {
  const dayStart = manilaDayStart(selectedDay);
  const activeReservations = reservations.filter((item) => manilaDayKey(item.startsAt) === selectedDay && item.courtId);
  const slots = Array.from({ length: SLOT_COUNT }, (_, index) => dayStart + (OPENING_HOUR * 60 + index * 30) * 60_000);
  const visibleCourts: CourtData[] = courts.length ? courts : Array.from({ length: 9 }, (_, index) => ({ id: index + 1, number: index + 1, name: null, maintenance: false }));
  return <div className="schedule-scroll" aria-label={`Court reservation schedule for ${selectedDay}`}>
    <div className="court-schedule-grid" style={{ gridTemplateColumns: `86px repeat(${visibleCourts.length}, minmax(132px, 1fr))`, gridTemplateRows: `52px repeat(${SLOT_COUNT}, 42px) 24px` }}>
      <div className="schedule-corner">Time</div>
      {visibleCourts.map((court, courtIndex) => <div className={`schedule-court-header ${court.maintenance ? "maintenance" : ""}`} style={{ gridColumn: courtIndex + 2, gridRow: 1 }} key={court.id}><strong>Court {court.number}</strong><small>{court.maintenance ? "Closed" : court.name || "Available"}</small></div>)}
      {slots.map((slot, slotIndex) => <div className="schedule-time" style={{ gridColumn: 1, gridRow: slotIndex + 2 }} key={slot}>{timeLabel(slot)}</div>)}
      <div className="schedule-time schedule-closing-time" style={{ gridColumn: 1, gridRow: SLOT_COUNT + 2 }}>{timeLabel(dayStart + CLOSING_HOUR * 60 * 60_000)}</div>
      {visibleCourts.flatMap((court, courtIndex) => slots.map((slot, slotIndex) => <button
        type="button"
        className={`schedule-cell ${court.maintenance ? "maintenance" : ""}`}
        style={{ gridColumn: courtIndex + 2, gridRow: slotIndex + 2 }}
        key={`${court.id}-${slot}`}
        disabled={court.maintenance}
        aria-label={`Create reservation for Court ${court.number} at ${timeLabel(slot)}`}
        onClick={() => onCreate(court.id, slot)}
        onDragOver={(event) => { if (!court.maintenance) event.preventDefault(); }}
        onDrop={(event) => { event.preventDefault(); const resizeId = event.dataTransfer.getData("text/reservation-resize-id"); const moveId = event.dataTransfer.getData("text/reservation-id"); if (resizeId) onResize(resizeId, slot + HALF_HOUR); else if (moveId) onMove(moveId, court.id, slot); }}
      />))}
      {activeReservations.map((item) => {
        const courtIndex = visibleCourts.findIndex((court) => court.id === item.courtId);
        const startMinutes = new Date(item.startsAt + 8 * 60 * 60_000).getUTCHours() * 60 + new Date(item.startsAt + 8 * 60 * 60_000).getUTCMinutes();
        const endMinutes = new Date(item.endsAt + 8 * 60 * 60_000).getUTCHours() * 60 + new Date(item.endsAt + 8 * 60 * 60_000).getUTCMinutes();
        const startSlot = Math.max(0, Math.floor((startMinutes - OPENING_HOUR * 60) / 30));
        const endSlot = Math.min(SLOT_COUNT, Math.ceil((endMinutes - OPENING_HOUR * 60) / 30));
        if (courtIndex < 0 || endSlot <= 0 || startSlot >= SLOT_COUNT) return null;
        return <button
          type="button"
          draggable
          className={`schedule-reservation ${reservationTone(item)}`}
          style={{ gridColumn: courtIndex + 2, gridRow: `${startSlot + 2} / ${Math.max(startSlot + 3, endSlot + 2)}` }}
          key={item.id}
          onClick={(event) => { event.stopPropagation(); onOpenReservation(item); }}
          onDragStart={(event) => { event.dataTransfer.setData("text/reservation-id", item.id); event.dataTransfer.effectAllowed = "move"; }}
        >
          <strong>{item.customerName}</strong><span>{timeLabel(item.startsAt)}–{timeLabel(item.endsAt)}</span><small>{item.playerCount} players · {item.paymentStatus.replace("_", " ")}</small><i className="reservation-resize-handle" draggable onDragStart={(event) => { event.stopPropagation(); event.dataTransfer.clearData(); event.dataTransfer.setData("text/reservation-resize-id", item.id); }}>↕ Resize</i>
        </button>;
      })}
    </div>
  </div>;
}
