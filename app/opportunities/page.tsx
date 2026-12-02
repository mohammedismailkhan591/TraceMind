"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "../../lib/supabase";
type O = {
  id: string;
  title: string;
  organization: string | null;
  description: string | null;
  source_url: string | null;
  category: string;
  status: string;
  priority: string;
  deadline: string | null;
  personal_notes: string | null;
  is_favorite: boolean;
};
const categories = [
  "Scholarships",
  "Internships",
  "Jobs",
  "Hackathons",
  "Competitions",
  "Courses",
  "Events",
];
export default function Page() {
  const s = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<O[]>([]),
    [loading, setLoading] = useState(true),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState<O | null>(null),
    [filter, setFilter] = useState("All"),
    [error, setError] = useState(""),
    [search, setSearch] = useState("");
  const [f, setF] = useState({
    title: "",
    organization: "",
    description: "",
    source_url: "",
    category: "Events",
    status: "Interested",
    priority: "Medium",
    deadline: "",
    personal_notes: "",
    is_favorite: false,
  });
  useEffect(() => {
    void load();
  }, []);
  async function load() {
    setLoading(true);
    const { data: u } = await s.auth.getUser();
    if (!u.user) {
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await s
      .from("opportunities")
      .select("*")
      .eq("user_id", u.user.id)
      .order("deadline", { ascending: true, nullsFirst: false });
    if (queryError) setError(queryError.message);
    else setRows((data || []) as O[]);
    setLoading(false);
  }
  async function save() {
    if (!f.title.trim()) {
      setError("Add an opportunity title.");
      return;
    }
    const { data: u } = await s.auth.getUser();
    if (!u.user) return;
    const p = {
      title: f.title.trim(),
      organization: f.organization.trim() || null,
      description: f.description.trim() || null,
      source_url: f.source_url.trim() || null,
      category: f.category,
      status: f.status,
      priority: f.priority,
      deadline: f.deadline ? new Date(f.deadline).toISOString() : null,
      personal_notes: f.personal_notes.trim() || null,
      is_favorite: f.is_favorite,
    };
    const r = editing
      ? await s.from("opportunities").update(p).eq("id", editing.id)
      : await s.from("opportunities").insert({ ...p, user_id: u.user.id });
    if (r.error) setError(r.error.message);
    else {
      setOpen(false);
      await load();
    }
  }
  async function remove(o: O) {
    if (!confirm("Delete this opportunity?")) return;
    const r = await s.from("opportunities").delete().eq("id", o.id);
    if (r.error) setError(r.error.message);
    else await load();
  }
  async function convert(o: O, kind: "task" | "event") {
    const { data: u } = await s.auth.getUser();
    if (!u.user) return;
    if (kind === "task") {
      const r = await s.from("action_items").insert({
        user_id: u.user.id,
        title: o.title,
        description: o.personal_notes || o.description || null,
        status: "Pending",
        priority: o.priority,
        category: o.category,
        due_at: o.deadline,
      });
      if (r.error) setError(r.error.message);
      else setError("Converted to an Action Item.");
    } else {
      const r = await s.from("calendar_events").insert({
        user_id: u.user.id,
        title: o.title,
        description: o.description || o.personal_notes || null,
        starts_at: o.deadline || new Date().toISOString(),
        category: o.category === "Hackathons" ? "Hackathons" : "Events",
        all_day: true,
      });
      if (r.error) setError(r.error.message);
      else setError("Added to Calendar.");
    }
  }
  function edit(o: O) {
    setEditing(o);
    setF({
      title: o.title,
      organization: o.organization || "",
      description: o.description || "",
      source_url: o.source_url || "",
      category: o.category,
      status: o.status,
      priority: o.priority,
      deadline: o.deadline ? o.deadline.slice(0, 16) : "",
      personal_notes: o.personal_notes || "",
      is_favorite: o.is_favorite,
    });
    setOpen(true);
  }
  function create() {
    setEditing(null);
    setF({
      title: "",
      organization: "",
      description: "",
      source_url: "",
      category: "Events",
      status: "Interested",
      priority: "Medium",
      deadline: "",
      personal_notes: "",
      is_favorite: false,
    });
    setOpen(true);
  }
  const shown = rows.filter(
    (o) =>
      (filter === "All" ||
        o.status === filter ||
        o.category === filter ||
        o.priority === filter) &&
      (o.title.toLowerCase().includes(search.toLowerCase()) ||
        o.organization?.toLowerCase().includes(search.toLowerCase()) ||
        o.description?.toLowerCase().includes(search.toLowerCase()) ||
        o.personal_notes?.toLowerCase().includes(search.toLowerCase()))
  );
  const summaryCounts = {
    all: rows.length,
    favorites: rows.filter((o) => o.is_favorite).length,
    applied: rows.filter(
      (o) => o.status === "Applied" || o.status === "Planning to Apply"
    ).length,
    upcoming: rows.filter(
      (o) => o.deadline && new Date(o.deadline).getTime() >= Date.now()
    ).length,
  };

  return (
    <main className="page tm-page-shell tm-opportunities">
      <header className="header">
        <div className="headerTop">
          <div>
            <span className="eyebrow">DISCOVER</span>
            <h1>Opportunities</h1>
            <p>Track scholarships, jobs, courses and competitions.</p>
          </div>
          <button className="primary" onClick={create}>
            ＋ Save opportunity
          </button>
        </div>
        <div className="toolbar">
          <div className="searchWrap">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              placeholder="Search opportunities…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search opportunities"
            />
            {search && (
              <button
                type="button"
                className="clearSearch"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                ×
              </button>
            )}
          </div>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter opportunities"
          >
            <option>All</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
            <option>High</option>
            <option>Medium</option>
            <option>Low</option>
            <option>Interested</option>
            <option>Planning to Apply</option>
            <option>Applied</option>
            <option>Accepted</option>
            <option>Rejected</option>
          </select>
        </div>
      </header>
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}

      <section className="summaryGrid" aria-label="Opportunity summary">
        <button
          type="button"
          className={`summaryCard ${
            filter === "All" ? "summaryCardActive" : ""
          }`}
          onClick={() => setFilter("All")}
        >
          <span className="summaryTop">
            <span>All opportunities</span>
            <i className="summaryIcon">◆</i>
          </span>
          <strong>{summaryCounts.all}</strong>
          <small>Total tracked items</small>
        </button>
        <button
          type="button"
          className="summaryCard"
          onClick={() => setFilter("Interested")}
        >
          <span className="summaryTop">
            <span>Interested</span>
            <i className="summaryIcon blue">↗</i>
          </span>
          <strong>
            {rows.filter((o) => o.status === "Interested").length}
          </strong>
          <small>Worth exploring</small>
        </button>
        <button
          type="button"
          className="summaryCard"
          onClick={() => setFilter("Applied")}
        >
          <span className="summaryTop">
            <span>Applied</span>
            <i className="summaryIcon green">✓</i>
          </span>
          <strong>{rows.filter((o) => o.status === "Applied").length}</strong>
          <small>Applications sent</small>
        </button>
        <button
          type="button"
          className="summaryCard"
          onClick={() => setFilter("High")}
        >
          <span className="summaryTop">
            <span>High priority</span>
            <i className="summaryIcon orange">!</i>
          </span>
          <strong>{rows.filter((o) => o.priority === "High").length}</strong>
          <small>Needs attention</small>
        </button>
      </section>

      {loading ? (
        <div className="empty">Loading opportunities…</div>
      ) : shown.length === 0 ? (
        <div className="empty">
          <strong>No opportunities saved</strong>
          <p>Save an opportunity to start tracking applications and deadlines.</p>
        </div>
      ) : (
        <section className="grid">
          {shown.map((o) => (
            <article key={o.id}>
              <div className="top">
                <span className="category">{o.category}</span>
                <button
                  onClick={async () => {
                    const r = await s
                      .from("opportunities")
                      .update({ is_favorite: !o.is_favorite })
                      .eq("id", o.id);
                    if (!r.error) await load();
                  }}
                  aria-label="Favorite"
                >
                  {o.is_favorite ? "★" : "☆"}
                </button>
              </div>
              <button className="body" onClick={() => edit(o)}>
                <h2>{o.title}</h2>
                {o.organization && <p className="org">{o.organization}</p>}
                <p>
                  {o.description ||
                    o.personal_notes ||
                    "No description added."}
                </p>
              </button>
              <div className="meta">
                <span className={`priority ${o.priority.toLowerCase()}`}>
                  {o.priority}
                </span>
                <span>{o.status}</span>
              </div>
              {o.deadline && (
                <div className="deadline">
                  Deadline ·{" "}
                  {new Date(o.deadline).toLocaleDateString()}
                </div>
              )}
              <div className="actions">
                <button onClick={() => void convert(o, "task")}>Create task</button>
                <button onClick={() => void convert(o, "event")}>Add event</button>
                {o.source_url && (
                  <a href={o.source_url} target="_blank" rel="noreferrer">
                    Open source
                  </a>
                )}
                <button onClick={() => void remove(o)}>Delete</button>
              </div>
            </article>
          ))}
        </section>
      )}
      {open && (
        <div
          className="backdrop"
          onMouseDown={(e) =>
            e.target === e.currentTarget && setOpen(false)
          }
        >
          <section className="modal">
            <header>
              <div>
                <span>OPPORTUNITY</span>
                <h2>{editing ? "Edit opportunity" : "Save opportunity"}</h2>
              </div>
              <button onClick={() => setOpen(false)}>×</button>
            </header>
            <label>
              Title
              <input
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            </label>
            <div className="row">
              <label>
                Organization
                <input
                  value={f.organization}
                  onChange={(e) => setF({ ...f, organization: e.target.value })}
                />
              </label>
              <label>
                Source URL
                <input
                  value={f.source_url}
                  onChange={(e) => setF({ ...f, source_url: e.target.value })}
                />
              </label>
            </div>
            <label>
              Description
              <textarea
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </label>
            <div className="row">
              <label>
                Category
                <select
                  value={f.category}
                  onChange={(e) => setF({ ...f, category: e.target.value })}
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  value={f.status}
                  onChange={(e) => setF({ ...f, status: e.target.value })}
                >
                  {["Interested", "Planning to Apply", "Applied", "Accepted", "Rejected", "Expired"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row">
              <label>
                Priority
                <select
                  value={f.priority}
                  onChange={(e) => setF({ ...f, priority: e.target.value })}
                >
                  <option>High</option>
                  <option>Medium</option>
                  <option>Low</option>
                </select>
              </label>
              <label>
                Application deadline
                <input
                  type="datetime-local"
                  value={f.deadline}
                  onChange={(e) => setF({ ...f, deadline: e.target.value })}
                />
              </label>
            </div>
            <label>
              Personal notes
              <textarea
                value={f.personal_notes}
                onChange={(e) => setF({ ...f, personal_notes: e.target.value })}
              />
            </label>
            <footer>
              <button onClick={() => setOpen(false)}>Cancel</button>
              <button className="primary" onClick={() => void save()}>
                {editing ? "Save changes" : "Save opportunity"}
              </button>
            </footer>
          </section>
        </div>
      )}
      <style jsx>{`
        .page{width:100%;max-width:1180px;min-height:100vh;margin:0 auto;padding:40px 36px 84px;box-sizing:border-box;color:var(--tm-text,#334155)}
        .header{display:flex;flex-direction:column;gap:16px;margin-bottom:20px}.headerTop{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}.headerTop>div{min-width:0}.eyebrow{display:block;margin-bottom:8px;color:var(--tm-brand,#5b5ce6);font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}.header h1{margin:0;color:var(--tm-text-strong,#172033);font-size:clamp(28px,3.2vw,36px);letter-spacing:-.04em}.header p{margin:8px 0 0;color:var(--tm-muted,#718096);font-size:14px}.primary{height:44px;padding:0 16px;border:0;border-radius:12px;background:var(--tm-brand,#5b5ce6);color:#fff;font-size:13px;font-weight:750;box-shadow:var(--shadow-sm,0 10px 26px rgba(15,23,42,.06));cursor:pointer;white-space:nowrap}.primary:hover{filter:brightness(.96)}
        .toolbar{display:flex;align-items:center;gap:12px}.searchWrap{position:relative;display:flex;align-items:center;flex:1;min-width:0;height:44px;padding:0 14px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:12px;background:var(--tm-card,#fff);box-shadow:var(--shadow-sm,0 10px 26px rgba(15,23,42,.06))}.searchWrap>span{color:var(--tm-muted,#718096);font-size:20px}.searchWrap input{flex:1;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--tm-text,#334155);padding:0 10px;font-size:13px}.searchWrap:focus-within{border-color:var(--tm-brand,#5b5ce6);box-shadow:0 0 0 3px var(--tm-brand-soft,rgba(124,117,248,.12))}.clearSearch{width:24px;height:24px;border:0;border-radius:50%;background:var(--tm-card-soft,#f8fafc);color:var(--tm-muted,#718096);cursor:pointer}.toolbar select{height:44px;min-width:150px;padding:0 34px 0 12px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:12px;background:var(--tm-card,#fff);color:var(--tm-text,#334155);font-size:13px;box-shadow:var(--shadow-sm,0 10px 26px rgba(15,23,42,.06))}
        .notice{display:flex;align-items:center;padding:14px 16px;margin-bottom:20px;border:1px solid rgba(220,38,38,.25);border-radius:14px;background:rgba(220,38,38,.08);color:#dc2626;font-size:13px}
        .summaryGrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:20px}.summaryCard{display:flex;flex-direction:column;justify-content:space-between;gap:10px;min-width:0;padding:18px 20px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:16px;background:var(--tm-card,#fff);box-shadow:var(--shadow-sm,0 10px 26px rgba(15,23,42,.06));text-align:left;cursor:pointer;transition:transform .16s,border-color .16s,box-shadow .16s}.summaryCard:hover{transform:translateY(-2px);border-color:rgba(124,117,248,.42)}.summaryCardActive{border-color:var(--tm-brand,#5b5ce6);box-shadow:0 0 0 1px var(--tm-brand,#5b5ce6),var(--shadow-sm,0 10px 26px rgba(15,23,42,.06))}.summaryTop{display:flex;align-items:center;justify-content:space-between;width:100%;color:var(--tm-muted,#718096);font-size:12px;font-weight:650}.summaryIcon{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:var(--tm-brand-soft,#eef2ff);color:var(--tm-brand,#5b5ce6);font-style:normal}.summaryIcon.blue{background:rgba(91,92,230,.14)}.summaryIcon.green{background:rgba(22,163,74,.14);color:#16a34a}.summaryIcon.orange{background:rgba(217,119,6,.15);color:#d97706}.summaryCard strong{color:var(--tm-text-strong,#172033);font-size:28px;line-height:1;letter-spacing:-.04em}.summaryCard small{color:var(--tm-muted,#718096);font-size:11px}
        .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.grid article{display:flex;flex-direction:column;gap:12px;min-width:0;padding:16px 18px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:16px;background:var(--tm-card,#fff);box-shadow:var(--shadow-sm,0 10px 26px rgba(15,23,42,.06));transition:border-color .16s,transform .16s}.grid article:hover{transform:translateY(-2px);border-color:rgba(124,117,248,.38)}
        .top,.meta,.actions{display:flex;align-items:center}.top{justify-content:space-between}.top button{width:30px;height:30px;border:0;border-radius:9px;background:transparent;color:#d97706;font-size:20px;cursor:pointer}.category{padding:4px 9px;border:1px solid rgba(124,117,248,.16);border-radius:999px;background:var(--tm-brand-soft,#eef2ff);color:var(--tm-brand,#5b5ce6);font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em}.body{width:100%;border:0;background:transparent;text-align:left;cursor:pointer;padding:0;color:inherit}.body h2{margin:0;color:var(--tm-text-strong,#172033);font-size:15px}.body p{margin:5px 0 0;color:var(--tm-muted,#718096);font-size:12px;line-height:1.55}.body .org{color:var(--tm-secondary,#475569);font-weight:650}.meta{gap:7px;flex-wrap:wrap}.meta span{padding:4px 8px;border-radius:8px;background:var(--tm-card-soft,#f8fafc);color:var(--tm-muted,#718096);font-size:10px;font-weight:700}.meta .priority.high{background:rgba(220,38,38,.09);color:#dc2626}.deadline{color:var(--tm-muted,#718096);font-size:11px}.actions{gap:7px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--tm-border,rgba(148,163,184,.24))}.actions button,.actions a{min-height:34px;padding:7px 9px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:9px;background:var(--tm-card-soft,#f8fafc);color:var(--tm-secondary,#475569);font-size:10px;font-weight:700;text-decoration:none;cursor:pointer}.actions button:last-child{margin-left:auto;border-color:rgba(244,63,94,.22);background:rgba(244,63,94,.08);color:#dc2626}
        .empty{text-align:center;padding:48px 20px;border:1px dashed var(--tm-border,rgba(148,163,184,.24));border-radius:16px;color:var(--tm-muted,#718096)}.empty strong{display:block;color:var(--tm-text-strong,#172033)}.empty p{margin:8px 0 0;font-size:12px}
        .backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:rgba(15,23,42,.38);backdrop-filter:blur(4px)}.modal{max-width:600px;width:min(600px,100%);max-height:calc(100vh - 40px);overflow:auto;background:var(--tm-card,#fff);border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:16px;padding:24px;box-shadow:var(--shadow-md,0 18px 42px rgba(79,70,229,.13))}.modal header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}.modal header span{color:var(--tm-brand,#5b5ce6);font-size:10px;font-weight:850;letter-spacing:.14em}.modal header h2{margin:5px 0 0}.modal header button{width:32px;height:32px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:9px;background:var(--tm-card-soft,#f8fafc);cursor:pointer}.modal label{display:block;margin-bottom:16px;color:var(--tm-text,#334155);font-size:12px;font-weight:700}.modal input,.modal textarea,.modal select{width:100%;box-sizing:border-box;margin-top:7px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:10px;background:var(--tm-card,#fff);color:var(--tm-text,#334155);padding:10px}.modal textarea{min-height:90px;resize:vertical}.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}.modal footer{display:flex;justify-content:flex-end;gap:10px}.modal footer button{height:42px;border:1px solid var(--tm-border,rgba(148,163,184,.24));border-radius:10px;background:var(--tm-card-soft,#f8fafc);color:var(--tm-text,#334155);padding:0 14px;font-weight:700}.modal footer .primary{border:0;background:var(--tm-brand,#5b5ce6);color:#fff}
        :global(html[data-theme="dark"]) .page{color:#cbd5e1}:global(html[data-theme="dark"]){--tm-card:#151f32;--tm-card-soft:#111827;--tm-text:#cbd5e1;--tm-text-strong:#f8fafc;--tm-muted:#94a3b8;--tm-secondary:#cbd5e1;--tm-border:rgba(148,163,184,.18);--tm-brand:#958fff;--tm-brand-soft:rgba(124,117,248,.14)}
        @media(max-width:950px){.page{padding:30px 22px 70px}.summaryGrid{grid-template-columns:repeat(2,minmax(0,1fr))}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:700px){.page{padding:24px 14px 58px}.headerTop{align-items:flex-start}.headerTop .primary{height:40px;padding:0 12px;font-size:12px}.toolbar{align-items:stretch;flex-direction:column}.toolbar select{width:100%}.summaryGrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.summaryCard{padding:14px}.grid{grid-template-columns:1fr}.row{grid-template-columns:1fr}.modal{padding:18px}.modal footer{flex-direction:column}.modal footer button{width:100%}}
        @media(prefers-reduced-motion:reduce){*{transition:none!important}}
      `}</style>
    </main>
  );
}
