"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { HealthReport } from "@/contract/fitness";
import { REPORT_KINDS } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Button, Chip, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Attachments } from "@/modules/files/ui/attachments";
import { Confirm, ErrorNote, PageHead, TrendChart, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";

const KIND_LABEL = { dexa: "DEXA scan", blood: "Blood test", general: "General check-up", medical: "Medical report" } as const;
type Marker = HealthReport["markers"][number];

export function ReportsView() {
  const params = useSearchParams();
  const reports = useLoad<{ items: HealthReport[] }>("/api/v1/fitness/reports");
  const [editing, setEditing] = useState<Partial<HealthReport> | null>(null);
  const [del, setDel] = useState<HealthReport | null>(null);
  const [marker, setMarker] = useState("");
  const act = useAction();
  const list = [...(reports.data?.items ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const opened = params.get("report");
  const markerNames = useMemo(() => [...new Set(list.flatMap((r) => r.markers.map((m) => m.name)))].sort(), [list]);
  const series = list.flatMap((r) => r.markers.filter((m) => m.name === marker).map((m) => ({ x: r.date, y: m.value, unit: m.unit }))).sort((a, b) => a.x.localeCompare(b.x));
  const today = todayLocal();
  const due = list.filter((r) => r.nextDue && r.nextDue >= today).sort((a, b) => a.nextDue!.localeCompare(b.nextDue!));

  const [linkClosed, setLinkClosed] = useState(false);
  const linked = opened && !linkClosed ? (list.find((x) => x.id === opened) ?? null) : null;
  const shown = editing ?? linked;

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Health reports" actions={<Button onClick={() => setEditing({ kind: "blood", date: today, markers: [] })}>Add report</Button>} />
      <ErrorNote error={act.error ?? reports.error} />
      {due.length > 0 && <p className="rounded-2xl border border-border bg-surface p-3 text-sm">Next due: {KIND_LABEL[due[0].kind]} on {fmtDate(due[0].nextDue)}. A reminder and a Calendar entry are set.</p>}
      {markerNames.length > 0 && (
        <section className="flex flex-col gap-2">
          <Field label="Marker trend">
            <Select value={marker} onChange={(e) => setMarker(e.target.value)}>
              <option value="">Choose a marker…</option>
              {markerNames.map((m) => <option key={m}>{m}</option>)}
            </Select>
          </Field>
          {marker && <TrendChart title={marker} points={series} unit={series[0]?.unit ?? ""} />}
        </section>
      )}
      {list.length === 0 && <EmptyState>No reports yet. Add DEXA scans, blood tests and check-ups to follow their results over time.</EmptyState>}
      <ul className="flex flex-col gap-2">
        {list.map((r) => {
          const out = r.markers.filter((m) => (m.low != null && m.value < m.low) || (m.high != null && m.value > m.high)).length;
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3">
              <button className="text-left" onClick={() => setEditing(r)}>
                <span className="font-medium">{r.title}</span>
                <span className="block text-xs text-muted">{KIND_LABEL[r.kind]} · {fmtDate(r.date)} · {r.markers.length} markers</span>
              </button>
              <span className="flex items-center gap-2">
                {out > 0 && <Chip tone="danger">{out} outside range</Chip>}
                <Button variant="ghost" onClick={() => setDel(r)}>Delete</Button>
              </span>
            </li>
          );
        })}
      </ul>
      <Dialog open={!!shown} title={shown?.id ? "Report" : "Add report"} onClose={() => { setEditing(null); setLinkClosed(true); }}>
        {shown && <ReportForm key={shown.id ?? "new"} report={shown} onDone={() => { setEditing(null); setLinkClosed(true); void reports.reload(); }} />}
      </Dialog>
      <Confirm open={!!del} title="Delete report" text={`Delete “${del?.title}”? Attached files stay in My Files.`} onClose={() => setDel(null)} onConfirm={async () => { await act.run(() => api(`/api/v1/fitness/reports/${del!.id}`, { method: "DELETE" })); setDel(null); void reports.reload(); }} />
    </div>
  );
}

function ReportForm({ report, onDone }: { report: Partial<HealthReport>; onDone: () => void }) {
  const [f, setF] = useState({
    kind: report.kind ?? "blood",
    title: report.title ?? "",
    date: report.date ?? todayLocal(),
    nextDue: report.nextDue ?? "",
    provider: report.provider ?? "",
    notes: report.notes ?? "",
    markers: (report.markers ?? []) as Marker[],
    dexa: report.dexa ?? {},
  });
  const act = useAction();
  const setM = (i: number, patch: Partial<Marker>) => setF({ ...f, markers: f.markers.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const num = (v: string) => (v === "" ? null : Number(v));
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { ...f, title: f.title || KIND_LABEL[f.kind], nextDue: f.nextDue || null, dexa: f.kind === "dexa" ? f.dexa : null, markers: f.markers.filter((m) => m.name) };
      if (await act.run(() => (report.id ? api(`/api/v1/fitness/reports/${report.id}`, { method: "PATCH", body }) : api("/api/v1/fitness/reports", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}>{REPORT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select></Field>
        <Field label="Title"><Input value={f.title} placeholder={KIND_LABEL[f.kind]} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Date"><Input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Next one due"><Input type="date" value={f.nextDue} onChange={(e) => setF({ ...f, nextDue: e.target.value })} /></Field>
      </div>
      <Field label="Clinic or lab"><Input value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></Field>
      {f.kind === "dexa" && (
        <div className="grid grid-cols-3 gap-2">
          {([["bodyFatPct", "Body fat %"], ["fatKg", "Fat (kg)"], ["leanKg", "Lean (kg)"], ["boneDensity", "Bone density"], ["tScore", "T-score"], ["visceralFatG", "Visceral fat (g)"]] as const).map(([k, l]) => (
            <Field key={k} label={l}><Input type="number" step="any" value={f.dexa[k] ?? ""} onChange={(e) => setF({ ...f, dexa: { ...f.dexa, [k]: num(e.target.value) } })} /></Field>
          ))}
        </div>
      )}
      <p className="text-sm font-medium">Markers</p>
      {f.markers.map((m, i) => (
        <div key={i} className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] items-end gap-1">
          <Input aria-label="Marker name" placeholder="Name" value={m.name} onChange={(e) => setM(i, { name: e.target.value })} />
          <Input aria-label="Value" type="number" step="any" placeholder="Value" value={Number.isNaN(m.value) ? "" : m.value} onChange={(e) => setM(i, { value: Number(e.target.value) })} />
          <Input aria-label="Unit" placeholder="Unit" value={m.unit} onChange={(e) => setM(i, { unit: e.target.value })} />
          <Input aria-label="Low" type="number" step="any" placeholder="Low" value={m.low ?? ""} onChange={(e) => setM(i, { low: num(e.target.value) })} />
          <Input aria-label="High" type="number" step="any" placeholder="High" value={m.high ?? ""} onChange={(e) => setM(i, { high: num(e.target.value) })} />
          <Button type="button" variant="ghost" aria-label="Remove marker" onClick={() => setF({ ...f, markers: f.markers.filter((_, j) => j !== i) })}>✕</Button>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={() => setF({ ...f, markers: [...f.markers, { name: "", value: 0, unit: "" }] })}>Add marker</Button>
      <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      {report.id ? <Attachments module="health_report" recordId={report.id} /> : <p className="text-xs text-muted">Save first, then attach the report file.</p>}
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}
