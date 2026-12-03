"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "../../lib/supabase";
type A = {
  id: string;
  title: string;
  description: string | null;
  organization: string | null;
  achieved_at: string;
  category: string;
  attachment_url: string | null;
};
const categories = [
  "Certificate",
  "Course",
  "Project",
  "Hackathon",
  "Award",
  "Recognition",
  "Personal Milestone",
];

export default function AchievementsPage() {
  const s = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<A[]>([]),
    [loading, setLoading] = useState(true),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState<A | null>(null),
    [error, setError] = useState("");
  const [f, setF] = useState({
    title: "",
    description: "",
    organization: "",
    achieved_at: "",
    category: "Personal Milestone",
    attachment_url: "",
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
    const { data, error: e } = await s
      .from("achievements")
      .select("*")
      .eq("user_id", u.user.id)
      .order("achieved_at", { ascending: false });
    if (e) setError(e.message);
    else setRows((data || []) as A[]);
    setLoading(false);
  }
  async function save() {
    if (!f.title.trim() || !f.achieved_at) {
      setError("Add a title and achievement date.");
      return;
    }
    const { data: u } = await s.auth.getUser();
    if (!u.user) return;
    const p = {
      title: f.title.trim(),
      description: f.description.trim() || null,
      organization: f.organization.trim() || null,
      achieved_at: f.achieved_at,
      category: f.category,
      attachment_url: f.attachment_url.trim() || null,
    };
    const r = editing
      ? await s.from("achievements").update(p).eq("id", editing.id)
      : await s.from("achievements").insert({ ...p, user_id: u.user.id });
    if (r.error) setError(r.error.message);
    else {
      setOpen(false);
      await load();
    }
  }
  async function remove(a: A) {
    if (!confirm("Delete this achievement?")) return;
    const r = await s.from("achievements").delete().eq("id", a.id);
    if (r.error) setError(r.error.message);
    else await load();
  }
  function edit(a: A) {
    setEditing(a);
    setF({
      title: a.title,
      description: a.description || "",
      organization: a.organization || "",
      achieved_at: a.achieved_at,
      category: a.category,
      attachment_url: a.attachment_url || "",
    });
    setOpen(true);
  }
  function create() {
    setEditing(null);
    setF({
      title: "",
      description: "",
      organization: "",
      achieved_at: new Date().toISOString().slice(0, 10),
      category: "Personal Milestone",
      attachment_url: "",
    });
    setOpen(true);
  }
  const currentYear = new Date().getFullYear();
  const recent = rows.filter(
    (a) => new Date(a.achieved_at).getFullYear() === currentYear
  ).length;
  return (
    <main className="page tm-page-shell tm-achievements">
      <header>
        <div>
          <span>REFLECT</span>
          <h1>Achievements</h1>
          <p>Build an honest timeline of your progress.</p>
        </div>
      </header>
      {error && <div className="notice">{error}</div>}
      <section className="stats">
        <div>
          <span>Total achievements</span>
          <strong>{rows.length}</strong>
        </div>
        <div>
          <span>This year</span>
          <strong>{recent}</strong>
        </div>
        <div>
          <span>Categories</span>
          <strong>{new Set(rows.map((r) => r.category)).size}</strong>
        </div>
      </section>
      <section className="summary">
        <div>
          <span>PROFESSIONAL SUMMARY</span>
          <h2>
            {rows.length
              ? `${rows.length} achievements recorded across ${new Set(
                  rows.map((r) => r.category)
                ).size} categories.`
              : "Your achievement summary will grow here."}
          </h2>
        </div>
        <p>
          {rows.slice(0, 5).map((r) => r.title).join(" · ") ||
            "No achievements recorded yet."}
        </p>
      </section>
      {loading ? (
        <div className="empty">Loading achievements…</div>
      ) : rows.length === 0 ? (
        <div className="empty">
          <strong>No achievements yet</strong>
          <p>Your completed courses, certificates and milestones will appear here when detected. Capture information to get started.</p>
          <a href="/capture" className="emptyLink">Go to Capture</a>
        </div>
      ) : (
        <section className="timeline">
          {rows.map((a) => (
            <article key={a.id}>
              <div className="dot" />
              <button className="card" onClick={() => edit(a)}>
                <div className="date">
                  {a.achieved_at && a.achieved_at.startsWith("0001-01-01")
                    ? "Date unknown"
                    : new Date(a.achieved_at + "T00:00:00").toLocaleDateString(
                        undefined,
                        {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        }
                      )}
                </div>
                <span className="category">{a.category}</span>
                <h2>{a.title}</h2>
                {a.organization && <p className="org">{a.organization}</p>}
                <p>{a.description || "No description added."}</p>
                {a.attachment_url && (
                  <a
                    href={a.attachment_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View attachment
                  </a>
                )}
              </button>
              <button className="delete" onClick={() => void remove(a)}>
                Delete
              </button>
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
                <span>ACHIEVEMENT</span>
                <h2>{editing ? "Edit achievement" : "Add achievement"}</h2>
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
            <label>
              Description
              <textarea
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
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
                Date
                <input
                  type="date"
                  value={f.achieved_at}
                  onChange={(e) => setF({ ...f, achieved_at: e.target.value })}
                />
              </label>
            </div>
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
                Attachment URL
                <input
                  value={f.attachment_url}
                  onChange={(e) => setF({ ...f, attachment_url: e.target.value })}
                />
              </label>
            </div>
            <footer>
              <button onClick={() => setOpen(false)}>Cancel</button>
              <button className="primary" onClick={() => void save()}>
                {editing ? "Save changes" : "Add achievement"}
              </button>
            </footer>
          </section>
        </div>
      )}
      <style jsx>{`
        .page {
          max-width: 1180px;
          margin: auto;
          padding: 38px 36px 80px;
        }
        .page > header {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          margin-bottom: 22px;
        }
        .page header > div > span,
        .modal header span,
        .summary > div > span {
          color: #6958f5;
          font-size: 10px;
          font-weight: 850;
          letter-spacing: 0.14em;
        }
        .page h1 {
          font-size: 34px;
        }
        .page header p,
        .summary p {
          color: var(--muted);
          margin-top: 6px;
        }
        .primary {
          border: 0;
          border-radius: 11px;
          background: #5b5ce6;
          color: #fff;
          padding: 11px 15px;
          font-weight: 750;
        }
        .notice {
          padding: 10px;
          border-radius: 10px;
          background: var(--surface-soft);
          color: var(--brand-strong);
          margin-bottom: 12px;
        }
        .stats {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          margin-bottom: 12px;
        }
        .stats div,
        .summary {
          padding: 18px;
          border: 1px solid var(--border);
          border-radius: 16px;
          background: var(--card);
        }
        .stats span {
          display: block;
          color: var(--muted);
          font-size: 12px;
        }
        .stats strong {
          display: block;
          font-size: 28px;
          margin-top: 5px;
        }
        .summary {
          margin-bottom: 18px;
        }
        .summary h2 {
          font-size: 18px;
          margin-top: 6px;
        }
        .timeline {
          position: relative;
          display: grid;
          gap: 12px;
        }
        .timeline:before {
          content: "";
          position: absolute;
          left: 14px;
          top: 20px;
          bottom: 20px;
          width: 1px;
          background: var(--border);
        }
        .timeline article {
          position: relative;
          padding-left: 36px;
        }
        .dot {
          position: absolute;
          left: 9px;
          top: 24px;
          width: 11px;
          height: 11px;
          border: 3px solid var(--card);
          border-radius: 50%;
          background: #6958f5;
          z-index: 2;
        }
        .card {
          width: 100%;
          display: grid;
          text-align: left;
          border: 1px solid var(--border);
          border-radius: 16px;
          background: var(--card);
          padding: 16px;
        }
        .card h2 {
          font-size: 17px;
          margin: 4px 0;
        }
        .card p {
          color: var(--muted);
        }
        .card a {
          margin-top: 8px;
          color: #5b5ce6;
        }
        .date,
        .category {
          font-size: 11px;
          color: #6958f5;
          font-weight: 800;
        }
        .org {
          font-weight: 700;
        }
        .delete {
          position: absolute;
          right: 10px;
          bottom: 10px;
          border: 0;
          background: transparent;
          color: var(--muted);
          font-size: 11px;
        }
        .empty {
          padding: 50px;
          text-align: center;
          border: 1px solid var(--border);
          border-radius: 16px;
          background: var(--card);
          color: var(--muted);
        }
        .empty a.emptyLink {
          display: inline-block;
          margin-top: 12px;
          color: #6958f5;
          text-decoration: underline;
          font-size: 13px;
          cursor: pointer;
        }
        .backdrop {
          position: fixed;
          inset: 0;
          z-index: 100;
          display: grid;
          place-items: center;
          padding: 20px;
          background: rgba(15, 23, 42, 0.45);
          backdrop-filter: blur(6px);
        }
        .modal {
          width: min(620px, 100%);
          display: grid;
          gap: 12px;
          padding: 20px;
          border: 1px solid var(--border);
          border-radius: 18px;
          background: var(--card);
        }
        .modal header,
        .modal footer {
          display: flex;
          justify-content: space-between;
        }
        .modal header button,
        .modal footer button {
          border: 1px solid var(--border);
          border-radius: 9px;
          background: var(--surface-subtle);
          padding: 9px 12px;
        }
        .modal label {
          display: grid;
          gap: 6px;
          font-size: 12px;
          font-weight: 700;
        }
        .modal input,
        .modal textarea,
        .modal select {
          border: 1px solid var(--border);
          border-radius: 10px;
          background: var(--card);
          padding: 9px;
        }
        .modal textarea {
          min-height: 70px;
        }
        .row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }
        @media (max-width: 760px) {
          .page {
            padding: 28px 16px 100px;
          }
          .stats {
            grid-template-columns: 1fr 1fr;
          }
          .row {
            grid-template-columns: 1fr;
          }
          .page > header {
            align-items: center;
          }
        }
        html[data-theme="dark"] {
          .page header > div > span,
          .modal header span,
          .summary > div > span,
          .date,
          .category { color: #7c75f8; }
          .primary { background: #7c75f8; }
          .dot { background: #7c75f8; }
          .card a { color: #7c75f8; }
          .empty a.emptyLink { color: #7c75f8; }
        }
      `}</style>
    </main>
  );
}
