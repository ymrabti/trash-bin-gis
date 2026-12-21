"use client";
import dynamic from "next/dynamic";
import { useCallback, useMemo, useState } from "react";
import {
  BIN_STATUSES, BIN_TYPES, LIMITS, MIME_KIND, ROLE_LABEL, STATUS_COLOR, STATUS_LABEL, can, type Role,
} from "@/lib/permissions";
import type { PointLL } from "./MapPanel";

const MapPanel = dynamic(() => import("./MapPanel"), {
  ssr: false, // the ArcGIS SDK needs the browser
  loading: () => <div className="map-loading">Loading map…</div>,
});

type Bin = {
  id: string; code: string; type: string; status: string; capacity_l: number | null; notes: string | null;
  version: number; created_by: string | null; updated_by: string | null; updated_at: string; lon: number; lat: number;
};
type Att = { id: string; kind: "photo" | "video"; mime: string; size_bytes: number; url: string };
type Draft = { code: string; type: string; status: string; capacity_l: string; notes: string };
type Msg = { kind: "error" | "info"; text: string } | null;

const EMPTY: Draft = { code: "", type: "general", status: "ok", capacity_l: "", notes: "" };

const uuid = () =>
  globalThis.crypto?.randomUUID?.() ??
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  return data;
}

function checkFile(f: File) {
  const kind = MIME_KIND[f.type];
  if (!kind) return `${f.name}: only JPEG, PNG, WebP, MP4, WebM or MOV files are accepted`;
  if (f.size > LIMITS[kind]) return `${f.name}: too large (limit ${LIMITS[kind] / 1024 / 1024} MB for ${kind}s)`;
  return null;
}

// Presigned upload: ask the server for a URL, then send the file straight to MinIO.
async function uploadFile(binId: string, file: File) {
  const { key, uploadUrl } = await api<{ key: string; uploadUrl: string }>("/api/uploads", {
    method: "POST",
    body: JSON.stringify({ binId, filename: file.name, mime: file.type, size: file.size }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!put.ok) throw new Error(`Uploading ${file.name} to storage failed`);
  return { key, mime: file.type };
}

export default function App({ user }: { user: { username: string; role: Role } }) {
  const [mode, setMode] = useState<"browse" | "create" | "edit">("browse");
  const [bin, setBin] = useState<Bin | null>(null);
  const [atts, setAtts] = useState<Att[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [pick, setPick] = useState<PointLL | null>(null);
  const [moving, setMoving] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const picking = mode === "create" || (mode === "edit" && moving);
  const selected = useMemo(() => (bin ? { lon: bin.lon, lat: bin.lat } : null), [bin]);
  const fail = (e: any) => setMsg({ kind: "error", text: e?.message ?? String(e) });

  const loadBin = useCallback(async (id: string) => {
    const d = await api<{ bin: Bin; attachments: Att[] }>(`/api/bins/${id}`);
    setBin(d.bin);
    setAtts(d.attachments);
  }, []);

  const onSelect = useCallback(
    async (attrs: Record<string, any> | null) => {
      if (mode !== "browse") return; // while adding or editing, map clicks must not switch the selected bin
      setMsg(null);
      if (!attrs) { setBin(null); setAtts([]); return; }
      try { await loadBin(attrs.id); } catch (e) { fail(e); }
    },
    [loadBin, mode]
  );

  function backToBrowse() {
    setMode("browse"); setPick(null); setMoving(false); setFiles([]); setDraft(EMPTY);
  }

  function startCreate() {
    setMsg(null); setBin(null); setAtts([]); setDraft(EMPTY); setFiles([]); setPick(null); setMode("create");
  }

  function startEdit() {
    if (!bin) return;
    setMsg(null); setPick(null); setMoving(false);
    setDraft({ code: bin.code, type: bin.type, status: bin.status, capacity_l: bin.capacity_l?.toString() ?? "", notes: bin.notes ?? "" });
    setMode("edit");
  }

  function useGps() {
    navigator.geolocation?.getCurrentPosition(
      (p) => setPick({ lon: +p.coords.longitude.toFixed(6), lat: +p.coords.latitude.toFixed(6) }),
      () => setMsg({ kind: "error", text: "Could not read your location. Click the map instead." })
    );
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = Array.from(list);
    const problem = next.map(checkFile).find(Boolean);
    if (problem) return setMsg({ kind: "error", text: problem });
    setMsg(null);
    setFiles((f) => [...f, ...next]);
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); }
  }

  const submitCreate = () => run(async () => {
    if (!pick) throw new Error("Click the map to place the bin, or use your location.");
    const id = uuid();
    const attachments = await Promise.all(files.map((f) => uploadFile(id, f)));
    await api("/api/bins", {
      method: "POST",
      body: JSON.stringify({
        id, code: draft.code, type: draft.type, status: draft.status,
        capacity_l: draft.capacity_l ? Number(draft.capacity_l) : null,
        notes: draft.notes || null, lon: pick.lon, lat: pick.lat, attachments,
      }),
    });
    backToBrowse();
    setRefreshKey((k) => k + 1);
    await loadBin(id);
    setMsg({ kind: "info", text: "Bin added." });
  });

  const submitEdit = () => run(async () => {
    if (!bin) return;
    await api(`/api/bins/${bin.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        version: bin.version, code: draft.code, type: draft.type, status: draft.status,
        capacity_l: draft.capacity_l ? Number(draft.capacity_l) : null,
        notes: draft.notes || null,
        ...(pick ? { lon: pick.lon, lat: pick.lat } : {}),
      }),
    });
    backToBrowse();
    setRefreshKey((k) => k + 1);
    await loadBin(bin.id);
    setMsg({ kind: "info", text: "Changes saved." });
  });

  const removeBin = () => run(async () => {
    if (!bin || !confirm(`Delete ${bin.code}? Its photos and videos are deleted too.`)) return;
    await api(`/api/bins/${bin.id}`, { method: "DELETE" });
    setBin(null); setAtts([]);
    setRefreshKey((k) => k + 1);
    setMsg({ kind: "info", text: "Bin deleted." });
  });

  const addToBin = (list: FileList | null) => run(async () => {
    if (!bin || !list) return;
    const next = Array.from(list);
    const problem = next.map(checkFile).find(Boolean);
    if (problem) throw new Error(problem);
    for (const f of next) {
      const up = await uploadFile(bin.id, f);
      await api(`/api/bins/${bin.id}/attachments`, { method: "POST", body: JSON.stringify(up) });
    }
    await loadBin(bin.id);
  });

  const removeAtt = (a: Att) => run(async () => {
    if (!bin || !confirm("Delete this file?")) return;
    await api(`/api/attachments/${a.id}`, { method: "DELETE" });
    await loadBin(bin.id);
  });

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const set = (k: keyof Draft) => (e: any) => setDraft({ ...draft, [k]: e.target.value });

  return (
    <div className="shell">
      <aside className="side">
        <header className="top">
          <h1>Bin register</h1>
          <div className="who">
            <span><b>{user.username}</b>, {ROLE_LABEL[user.role]}</span>
            <button className="link" onClick={logout}>Sign out</button>
          </div>
          <div className="legend" aria-label="Map legend">
            {BIN_STATUSES.map((s) => (
              <span key={s}><i className="dot" style={{ background: STATUS_COLOR[s] }} />{STATUS_LABEL[s]}</span>
            ))}
          </div>
        </header>

        <div className="panel">
          {msg && <p className={`msg ${msg.kind === "error" ? "error" : ""}`} role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p>}

          {mode === "browse" && !bin && (
            <div className="empty">
              <p>Select a bin on the map to see its details and photos.</p>
              {can(user.role, "create") && <button className="btn primary" onClick={startCreate}>Add a bin</button>}
            </div>
          )}

          {mode === "browse" && bin && (
            <article className={`record s-${bin.status}`}>
              <div className="code">{bin.code}</div>
              <div className="sub"><i className="dot" style={{ background: STATUS_COLOR[bin.status] }} />{STATUS_LABEL[bin.status] ?? bin.status}, {bin.type}</div>
              <dl className="rows">
                <div><dt>Capacity</dt><dd>{bin.capacity_l ? `${bin.capacity_l} L` : "Not recorded"}</dd></div>
                <div><dt>Notes</dt><dd>{bin.notes || "None"}</dd></div>
                <div><dt>Location</dt><dd>{bin.lat.toFixed(5)}, {bin.lon.toFixed(5)}</dd></div>
                <div><dt>Last change</dt><dd>{new Date(bin.updated_at).toLocaleString()} by {bin.updated_by ?? "unknown"}</dd></div>
                <div><dt>Added by</dt><dd>{bin.created_by ?? "unknown"}</dd></div>
              </dl>

              <div className="media">
                {atts.map((a) => (
                  <figure key={a.id}>
                    {a.kind === "photo"
                      ? <><img src={a.url} alt={`Photo of ${bin.code}`} loading="lazy" /><a className="open" href={a.url} target="_blank" rel="noreferrer" aria-label="Open photo" /></>
                      : <video src={a.url} controls preload="metadata" />}
                    <figcaption>
                      <span>{a.kind === "photo" ? "Photo" : "Video"}</span>
                      {can(user.role, "delete") && <button className="link" onClick={() => removeAtt(a)}>Delete</button>}
                    </figcaption>
                  </figure>
                ))}
              </div>
              {atts.length === 0 && <p className="empty" style={{ marginTop: 12 }}>No photos or videos yet.</p>}

              <div className="actions">
                {can(user.role, "create") && (
                  <label className="btn small" style={{ cursor: "pointer" }}>
                    Add photo or video
                    <input type="file" hidden multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                      onChange={(e) => { addToBin(e.target.files); e.target.value = ""; }} />
                  </label>
                )}
                {can(user.role, "update") && <button className="btn small" onClick={startEdit}>Edit</button>}
                {can(user.role, "delete") && <button className="btn small danger" onClick={removeBin} disabled={busy}>Delete</button>}
              </div>
              {can(user.role, "create") && (
                <div className="actions"><button className="btn primary small" onClick={startCreate}>Add a bin</button></div>
              )}
            </article>
          )}

          {mode !== "browse" && (
            <form className="edit" onSubmit={(e) => { e.preventDefault(); mode === "create" ? submitCreate() : submitEdit(); }}>
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{mode === "create" ? "Add a bin" : `Edit ${bin?.code}`}</h2>

              <div className={`place ${pick ? "set" : ""}`}>
                {pick
                  ? <>New location: {pick.lat.toFixed(5)}, {pick.lon.toFixed(5)}</>
                  : mode === "create"
                    ? <>Click the map to place the bin.</>
                    : <>Location is unchanged. Move it if the bin is in a different spot.</>}
                <div className="row">
                  {mode === "edit" && !moving && <button type="button" className="btn small" onClick={() => setMoving(true)}>Move on the map</button>}
                  {mode === "edit" && moving && <button type="button" className="btn small" onClick={() => setMoving(false)}>Stop moving</button>}
                  {mode === "create" && <button type="button" className="btn small" onClick={useGps}>Use my location</button>}
                </div>
              </div>

              <label className="f">Code
                <input value={draft.code} onChange={set("code")} required maxLength={50} placeholder="BIN-101" />
              </label>
              <div className="two">
                <label className="f">Type
                  <select value={draft.type} onChange={set("type")}>{BIN_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
                </label>
                <label className="f">Status
                  <select value={draft.status} onChange={set("status")}>{BIN_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
                </label>
              </div>
              <label className="f">Capacity in litres
                <input type="number" min={1} max={100000} value={draft.capacity_l} onChange={set("capacity_l")} />
              </label>
              <label className="f">Notes
                <textarea value={draft.notes} onChange={set("notes")} maxLength={1000} />
              </label>

              {mode === "create" && (
                <div className="files">
                  <label className="btn small" style={{ cursor: "pointer" }}>
                    Add photos or videos
                    <input type="file" hidden multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                      onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                  </label>
                  {files.length > 0 && (
                    <ul>{files.map((f, i) => (
                      <li key={i}>{f.name} <button type="button" className="link" onClick={() => setFiles(files.filter((_, j) => j !== i))}>remove</button></li>
                    ))}</ul>
                  )}
                  <div style={{ marginTop: 6 }}>Photos up to 10 MB, videos up to 50 MB.</div>
                </div>
              )}

              <div className="actions" style={{ marginTop: 0 }}>
                <button className="btn primary" disabled={busy}>{busy ? "Saving…" : mode === "create" ? "Add bin" : "Save changes"}</button>
                <button type="button" className="btn" onClick={backToBrowse} disabled={busy}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      </aside>

      <div className="map-wrap">
        <MapPanel picking={picking} pick={pick} selected={selected} refreshKey={refreshKey} onPick={setPick} onSelect={onSelect} />
      </div>
    </div>
  );
}
