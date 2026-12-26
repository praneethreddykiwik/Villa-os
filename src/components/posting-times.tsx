"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, X } from "lucide-react";
import { Button, SectionTitle } from "./ui";

const MAX = 12;
const nice = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** The fixed times of day that "Next open slot" picks from. */
export function PostingTimes({ brandId, times: saved, zone, canEdit }: { brandId: string; times: string[]; zone: string; canEdit: boolean }) {
  const router = useRouter();
  const [times, setTimes] = useState(saved);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = times.join() !== saved.join();

  function add() {
    if (!adding) return setNote({ ok: false, text: "Choose a time first." });
    if (times.includes(adding)) return setNote({ ok: false, text: `${nice(adding)} is already in the list.` });
    setTimes([...times, adding].sort());
    setAdding("");
    setNote(null);
  }

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/slots", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ brandId, times }) });
      const json = await res.json().catch(() => ({}));
      const ok = res.ok && Boolean(json.ok);
      setNote({ ok, text: ok ? "Saved. New posts will use these times." : json.error ?? "The times could not be saved. Please try again." });
      if (ok) router.refresh();
    } catch {
      setNote({ ok: false, text: "The connection dropped. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="posting-times" className="scroll-mt-24">
      <SectionTitle title="Posting times" hint={`"Next open slot" uses the first free one, every day, in ${zone} time. Posts already scheduled do not move.`} />
      <ul className="flex flex-wrap gap-2">
        {times.map((t) => (
          <li key={t} className="tnum flex min-h-10 items-center gap-1 rounded-[9px] border border-ink-700 bg-ink-850 pl-3 pr-1 text-[15px] text-mist-100">
            <span className={canEdit ? "" : "pr-2"}>{nice(t)}</span>
            {canEdit && (
              <button
                type="button" aria-label={`Remove ${nice(t)}`} disabled={busy || times.length === 1}
                title={times.length === 1 ? "Keep at least one time" : undefined}
                onClick={() => { setTimes(times.filter((x) => x !== t)); setNote(null); }}
                className="grid h-9 w-9 place-items-center rounded-lg text-mist-400 hover:bg-ink-700 hover:text-mist-100 disabled:opacity-40"
              >
                <X size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {times.length < MAX ? (
            <>
              <input
                type="time" aria-label="New posting time" value={adding} onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") add(); }}
                className="tnum h-10 rounded-[9px] border border-ink-700 bg-ink-850 px-3 text-[15px] text-mist-100 outline-none focus:border-brand-500"
              />
              <Button variant="secondary" disabled={busy} onClick={add}><Plus size={14} />Add time</Button>
            </>
          ) : <span className="text-[13px] text-mist-400">That is the most you can have ({MAX}).</span>}
          <Button disabled={busy || !changed} onClick={save}>{busy && <Loader2 size={14} className="animate-spin" />}Save times</Button>
        </div>
      )}
      {note && <p role="status" className={`mt-3 text-[14px] ${note.ok ? "text-good-400" : "text-bad-400"}`}>{note.text}</p>}
    </section>
  );
}
