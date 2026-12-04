"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, isSupabaseConfigured } from "../../lib/supabase";

type CalendarEvent = {
  id: string;
  memory_id: string | null;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  category: "Personal" | "Education" | "Career" | "Hackathons" | "Events" | "Deadlines";
  all_day: boolean;
};

const categories = ["Personal", "Education", "Career", "Hackathons", "Events", "Deadlines"] as const;

export default function CalendarPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", starts_at: "", ends_at: "", category: "Personal", all_day: false });
  const [error, setError] = useState("");

  useEffect(() => { void loadEvents(); }, [cursor, view]);

  async function loadEvents() {
    setLoading(true);
    setError("");
    if (!isSupabaseConfigured()) { setEvents([]); setLoading(false); return; }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setLoading(false); return; }
    const start = new Date(cursor);
    let end = new Date(cursor);
    if (view === "month") { start.setDate(1); start.setHours(0, 0, 0, 0); end = new Date(start.getFullYear(), start.getMonth() + 1, 1); }
    else if (view === "week") { const offset = (start.getDay() + 6) % 7; start.setDate(start.getDate() - offset); start.setHours(0, 0, 0, 0); end = new Date(start); end.setDate(start.getDate() + 7); }
    else { start.setHours(0, 0, 0, 0); end = new Date(start); end.setDate(start.getDate() + 1); }
    const { data, error: queryError } = await supabase.from("calendar_events").select("*, memory_id").gte("starts_at", start.toISOString()).lt("starts_at", end.toISOString()).order("starts_at");
    if (queryError) setError(queryError.message);
    else setEvents((data || []) as CalendarEvent[]);
    setLoading(false);
  }

  function move(direction: number) {
    const next = new Date(cursor);
    if (view === "month") next.setMonth(next.getMonth() + direction);
    else if (view === "week") next.setDate(next.getDate() + direction * 7);
    else next.setDate(next.getDate() + direction);
    setCursor(next);
  }

  function openCreate(date?: Date) {
    const starts = date ? new Date(date) : new Date(cursor);
    starts.setSeconds(0, 0);
    if (!date) starts.setHours(9, 0, 0, 0);
    setEditing(null);
    setForm({ title: "", description: "", starts_at: starts.toISOString().slice(0, 16), ends_at: "", category: "Personal", all_day: false });
    setOpen(true);
  }

  function openEdit(event: CalendarEvent) {
    setEditing(event);
    setForm({ title: event.title, description: event.description || "", starts_at: event.starts_at.slice(0, 16), ends_at: event.ends_at?.slice(0, 16) || "", category: event.category, all_day: event.all_day });
    setOpen(true);
  }

  function openEvent(event: CalendarEvent) {
    if (event.memory_id) {
      router.push(`/memories/${event.memory_id}`);
    } else {
      openEdit(event);
    }
  }

  async function saveEvent() {
    if (!form.title.trim() || !form.starts_at) { setError("Add a title and date."); return; }
    const payload = { title: form.title.trim(), description: form.description.trim() || null, starts_at: new Date(form.starts_at).toISOString(), ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null, category: form.category, all_day: form.all_day };
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const result = editing
      ? await supabase.from("calendar_events").update(payload).eq("id", editing.id)
      : await supabase.from("calendar_events").insert({ ...payload, user_id: auth.user.id });
    if (result.error) setError(result.error.message);
    else { setOpen(false); setEditing(null); await loadEvents(); }
  }

  async function deleteEvent(eventId: string) {
    if (!confirm("Delete this calendar event?")) return;
    const { error: deleteError } = await supabase.from("calendar_events").delete().eq("id", eventId);
    if (deleteError) setError(deleteError.message); else await loadEvents();
  }

  const monthDays = useMemo(() => {
    if (view !== "month") return [];
    const year = cursor.getFullYear(); const month = cursor.getMonth();
    const first = new Date(year, month, 1); const start = new Date(first); start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => { const day = new Date(start); day.setDate(start.getDate() + i); return day; });
  }, [cursor, view]);

  const heading = view === "month" ? cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : cursor.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <main className="calendar-page tm-page-shell tm-calendar">
      <header className="calendar-header"><div><span className="eyebrow">ORGANIZE</span><h1>Calendar</h1><p>Plan deadlines, memories and important moments.</p></div></header>
      {error && <div className="error">{error}</div>}
      <section className="calendar-toolbar"><button type="button" onClick={() => setCursor(new Date())}>Today</button><div><button type="button" aria-label="Previous" onClick={() => move(-1)}>‹</button><button type="button" aria-label="Next" onClick={() => move(1)}>›</button></div><strong>{heading}</strong><div className="view-switcher">{(["month", "week", "day"] as const).map((item) => <button key={item} type="button" className={view === item ? "active" : ""} onClick={() => setView(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}</div></section>
      <div className="calendar-layout">
        <section className="calendar-grid-wrap">
          {loading ? <div className="loading">Loading calendar…</div> : view === "month" ? (
            <div className="month-grid"><div className="weekday-row">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((day) => <span key={day}>{day}</span>)}</div><div className="days-grid">{monthDays.map((day) => { const dayEvents = events.filter((event) => new Date(event.starts_at).toDateString() === day.toDateString()); return <button type="button" key={day.toISOString()} className={`day-cell ${day.getMonth() !== cursor.getMonth() ? "muted-day" : ""}`} onDoubleClick={() => openCreate(day)} onClick={() => setCursor(day)}><span className="day-number">{day.getDate()}</span>{dayEvents.slice(0, 3).map((event) => <span key={event.id} className={`event-chip ${event.category.toLowerCase()}`} onClick={(e) => { e.stopPropagation(); openEvent(event); }}>{event.title}</span>)}</button>; })}</div></div>
          ) : (
            <div className="agenda-view">{events.length ? events.map((event) => <button type="button" key={event.id} className="agenda-event" onClick={() => openEvent(event)}><span className="agenda-time">{event.all_day ? "All day" : new Date(event.starts_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span><span><strong>{event.title}</strong><small>{event.category}{event.description ? ` · ${event.description}` : ""}</small></span></button>) : <div className="empty"><p>Your schedule will appear here as TraceMind detects events from your captures.</p><a href="/capture" className="emptyLink">Go to Capture</a></div>}</div>
          )}
        </section>
        <aside className="upcoming"><h2>Upcoming</h2>{events.filter((event) => new Date(event.starts_at) >= new Date()).slice(0, 6).map((event) => <button type="button" key={event.id} onClick={() => openEvent(event)}><span>{new Date(event.starts_at).toLocaleDateString(undefined, { day: "2-digit", month: "short" })}</span><div><strong>{event.title}</strong><small>{event.category}</small></div></button>)}{events.length === 0 && <div className="empty"><p>Your schedule will appear here as TraceMind detects events from your captures.</p><a href="/capture" className="emptyLink">Go to Capture</a></div>}</aside>
      </div>

      {open && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}><section className="modal" role="dialog" aria-modal="true" aria-label={editing ? "Edit event" : "Add event"}><header><div><span className="eyebrow">{editing ? "EDIT EVENT" : "NEW EVENT"}</span><h2>{editing ? "Edit event" : "Add event"}</h2></div><button type="button" onClick={() => setOpen(false)}>×</button></header>{error && <div className="error">{error}</div>}<label>Title<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Event title" /></label><label>Description<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional description" /></label><div className="form-row"><label>Start<input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} /></label><label>End<input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} /></label></div><div className="form-row"><label>Category<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label><label className="check"><input type="checkbox" checked={form.all_day} onChange={(e) => setForm({ ...form, all_day: e.target.checked })} />All day</label></div><footer>{editing && <button type="button" className="danger" onClick={() => deleteEvent(editing.id)}>Delete</button>}<button type="button" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="primary" onClick={() => void saveEvent()}>{editing ? "Save changes" : "Create event"}</button></footer></section></div>}

      <style jsx>{`
        .calendar-page{max-width:1180px;margin:auto;padding:38px 36px 80px}.calendar-header{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:24px}.eyebrow{display:block;color:#6958f5;font-size:10px;font-weight:850;letter-spacing:.14em;margin-bottom:8px}.calendar-header h1{font-size:34px;letter-spacing:-.04em}.calendar-header p{color:var(--muted);margin-top:6px}.primary{border:0;border-radius:11px;background:#5b5ce6;color:#fff;padding:11px 15px;font-weight:750}.error{margin-bottom:12px;padding:11px 13px;border-radius:10px;background:#fff1f2;color:#b91c1c}.calendar-toolbar{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--border);border-radius:16px;background:var(--card);margin-bottom:14px}.calendar-toolbar button{border:1px solid var(--border);border-radius:9px;background:var(--surface-subtle);padding:8px 10px}.calendar-toolbar strong{margin-right:auto}.view-switcher{display:flex}.view-switcher .active{background:#5b5ce6;color:#fff}.calendar-layout{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:14px}.calendar-grid-wrap,.upcoming{border:1px solid var(--border);border-radius:18px;background:var(--card);overflow:hidden}.loading,.empty{padding:40px;text-align:center;color:var(--muted)}.empty a.emptyLink,.emptyLink{display:inline-block;margin-top:10px;color:#6958f5;text-decoration:underline;font-size:13px;cursor:pointer}.empty a.emptyLink:hover,.emptyLink:hover{text-decoration:none}.weekday-row,.days-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.weekday-row span{text-align:center;padding:10px;color:var(--muted);font-size:11px;font-weight:800}.day-cell{min-width:0;min-height:105px;display:flex;flex-direction:column;align-items:stretch;gap:4px;padding:7px;border:1px solid var(--border);background:var(--card);text-align:left}.day-number{font-size:11px;font-weight:800}.muted-day{opacity:.42}.event-chip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:6px;padding:4px 6px;background:#eef2ff;color:#4338ca;font-size:9px;font-weight:750}.event-chip.deadlines{background:#fff1f2;color:#be123c}.upcoming{padding:16px}.upcoming h2{font-size:15px;margin-bottom:12px}.upcoming button{width:100%;display:flex;align-items:center;gap:10px;border:0;border-bottom:1px solid var(--border);background:transparent;padding:11px 2px;text-align:left}.upcoming button>span{display:grid;place-items:center;width:43px;height:43px;border-radius:11px;background:var(--surface-soft);color:#5b5ce6;font-size:10px;font-weight:850}.upcoming strong,.upcoming small{display:block}.upcoming small{color:var(--muted);margin-top:3px}.agenda-view{padding:10px}.agenda-event{width:100%;display:grid;grid-template-columns:80px 1fr;align-items:center;border:0;border-bottom:1px solid var(--border);background:transparent;padding:13px;text-align:left}.agenda-time{color:#5b5ce6;font-size:11px;font-weight:800}.agenda-event strong,.agenda-event small{display:block}.agenda-event small{color:var(--muted);margin-top:4px}.modal-backdrop{position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:20px;background:rgba(15,23,42,.42);backdrop-filter:blur(8px)}.modal{width:min(560px,100%);max-height:calc(100dvh - 40px);overflow:auto;border:1px solid var(--border);border-radius:20px;background:var(--card);padding:20px;box-shadow:var(--shadow-md)}.modal header,.modal footer{display:flex;align-items:center;justify-content:space-between}.modal header>button{border:0;background:transparent;font-size:24px}.modal label{display:grid;gap:7px;margin-top:14px;font-size:12px;font-weight:750}.modal input,.modal textarea,.modal select{width:100%;border:1px solid var(--border);border-radius:10px;background:var(--surface-subtle);padding:10px}.modal textarea{min-height:88px;resize:vertical}.form-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}.check{display:flex!important;grid-template-columns:auto 1fr!important;align-items:center}.check input{width:auto}.modal footer{justify-content:flex-end;gap:8px;margin-top:18px}.modal footer button{border:1px solid var(--border);border-radius:9px;background:var(--surface-subtle);padding:9px 12px}.modal footer .primary{background:#5b5ce6;color:#fff}.modal footer .danger{margin-right:auto;color:#dc2626;background:#fff1f2;border-color:#fecdd3}@media(max-width:900px){.calendar-layout{grid-template-columns:1fr}.upcoming{display:none}.day-cell{min-height:82px}.calendar-toolbar{flex-wrap:wrap}.calendar-toolbar strong{width:100%;order:-1}}@media(max-width:600px){.calendar-page{padding:24px 14px 100px}.calendar-header{align-items:flex-start}.calendar-header h1{font-size:28px}.weekday-row span{font-size:9px}.day-cell{min-height:72px;padding:4px}.event-chip{font-size:7px}.form-row{grid-template-columns:1fr}}html[data-theme="dark"]{.eyebrow,.empty a.emptyLink,.emptyLink{color:#7c75f8}.primary,.view-switcher .active,.modal footer .primary{background:#7c75f8}.error{background:rgba(239,68,68,.12);color:#f87171}.event-chip{background:rgba(124,117,248,.15);color:#a78bfa}.event-chip.deadlines{background:rgba(239,68,68,.12);color:#f87171}.upcoming button>span{color:#7c75f8}.agenda-time{color:#7c75f8}.modal footer .danger{color:#f87171;background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.25)}}
      `}</style>
    </main>
  );
}
