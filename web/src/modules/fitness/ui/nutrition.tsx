"use client";

import { useCallback, useMemo, useState } from "react";
import type { Food, FoodEntry, FitnessOverview, SavedMeal, Water } from "@/contract/fitness";
import { UNITS } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Button, Chip, Dialog, EmptyState, Field, Input, Select } from "@/components/ui";
import { ErrorNote, Meter, PageHead, Tabs, fmtNum, shiftDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { scaleNutrients, sumNutrients, toGrams } from "../logic";
import { BarcodeScanner } from "./barcode";

type Adding = { meal: string; planned: boolean };

export function NutritionView() {
  const [date, setDate] = useState(todayLocal());
  const day = useLoad<FitnessOverview>(`/api/v1/fitness/overview?date=${date}`);
  const entries = useLoad<{ items: FoodEntry[] }>(`/api/v1/fitness/food-entries?from=${date}&to=${date}`);
  const water = useLoad<{ items: Water[] }>(`/api/v1/fitness/water?from=${date}&to=${date}`);
  const meals = useLoad<{ items: SavedMeal[] }>("/api/v1/fitness/meals");
  const act = useAction();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [saveMeal, setSaveMeal] = useState<string | null>(null);
  const [mealName, setMealName] = useState("");

  const reload = () => { void entries.reload(); void day.reload(); void water.reload(); };
  const profile = day.data?.profile;
  const targets = day.data?.today.targets;
  const eaten = sumNutrients((entries.data?.items ?? []).filter((e) => !e.planned).map((e) => e.nutrients));
  const waterMl = (water.data?.items ?? []).reduce((a, w) => a + w.ml, 0);

  const copyFrom = (from: string, meal?: string) => act.run(async () => { await api("/api/v1/fitness/food-entries/copy", { method: "POST", body: { from, to: date, meal: meal ?? null } }); reload(); });
  const addWater = (ml: number) => act.run(async () => { await api("/api/v1/fitness/water", { method: "POST", body: { date, ml } }); reload(); });
  const removeEntry = (id: string) => act.run(async () => { await api(`/api/v1/fitness/food-entries/${id}`, { method: "DELETE" }); reload(); });
  const markEaten = (e: FoodEntry) => act.run(async () => { await api(`/api/v1/fitness/food-entries/${e.id}`, { method: "PATCH", body: { planned: false } }); reload(); });

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Nutrition" actions={<>
        <Button variant="secondary" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}>‹</Button>
        <Input type="date" aria-label="Day" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-auto" />
        <Button variant="secondary" aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))}>›</Button>
      </>} />
      <ErrorNote error={act.error ?? entries.error ?? day.error} />
      {targets && (
        <section className="grid gap-3 rounded-2xl border border-border bg-surface p-4 md:grid-cols-2">
          <Meter label="Calories" value={eaten.kcal} target={targets.kcal} unit="kcal" />
          <Meter label="Protein" value={eaten.protein} target={targets.protein} unit="g" over="good" />
          <Meter label="Carbs" value={eaten.carbs} target={targets.carbs} unit="g" />
          <Meter label="Fat" value={eaten.fat} target={targets.fat} unit="g" />
          <Meter label="Fiber" value={eaten.fiber} target={targets.fiber} unit="g" over="good" />
          <div className="flex flex-col gap-2">
            <Meter label="Water" value={waterMl} target={targets.waterMl} unit="ml" over="good" />
            <div className="flex gap-2">{[250, 500].map((ml) => <Button key={ml} variant="secondary" onClick={() => addWater(ml)}>+{ml} ml</Button>)}</div>
          </div>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => copyFrom(shiftDate(date, -1))}>Copy yesterday</Button>
        {meals.data?.items.length ? (
          <Select aria-label="Log a saved meal" value="" onChange={async (e) => { const id = e.target.value; if (id) await act.run(async () => { await api(`/api/v1/fitness/meals/${id}/log`, { method: "POST", body: { date, meal: profile?.meals[0]?.key ?? "breakfast" } }); reload(); }); }}>
            <option value="">Log a saved meal…</option>
            {meals.data.items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        ) : null}
      </div>
      {(profile?.meals ?? []).map((m) => {
        const items = (entries.data?.items ?? []).filter((e) => e.meal === m.key);
        const total = sumNutrients(items.filter((e) => !e.planned).map((e) => e.nutrients));
        return (
          <section key={m.key} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{m.name} <span className="text-sm font-normal text-muted">{fmtNum(total.kcal)} kcal</span></h2>
              <div className="flex gap-1">
                <Button variant="ghost" onClick={() => setAdding({ meal: m.key, planned: false })}>Add</Button>
                <Button variant="ghost" onClick={() => setAdding({ meal: m.key, planned: true })}>Plan</Button>
                <Button variant="ghost" onClick={() => copyFrom(shiftDate(date, -1), m.key)}>Copy yesterday</Button>
                {items.length > 0 && <Button variant="ghost" onClick={() => { setSaveMeal(m.key); setMealName(m.name); }}>Save as meal</Button>}
              </div>
            </div>
            {items.length === 0 ? <p className="text-sm text-muted">Nothing logged.</p> : (
              <ul className="flex flex-col divide-y divide-border">
                {items.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      {e.name} {e.planned && <Chip>planned</Chip>}
                      <span className="block text-xs text-muted">{e.quantity} {e.servingLabel ?? e.unit} · {fmtNum(e.nutrients.kcal)} kcal · P {fmtNum(e.nutrients.protein, 1)} · C {fmtNum(e.nutrients.carbs, 1)} · F {fmtNum(e.nutrients.fat, 1)}</span>
                    </span>
                    <span className="flex gap-1">
                      {e.planned && <Button variant="ghost" onClick={() => markEaten(e)}>Eaten</Button>}
                      <Button variant="ghost" aria-label={`Remove ${e.name}`} onClick={() => removeEntry(e.id)}>✕</Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <Dialog open={!!adding} title={adding?.planned ? "Plan food" : "Add food"} onClose={() => setAdding(null)}>
        {adding && <AddFood date={date} target={adding} onDone={() => { setAdding(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!saveMeal} title="Save as a meal" error={act.error} onClose={() => { act.setError(null); setSaveMeal(null); }}>
        <form className="flex flex-col gap-3" onSubmit={async (ev) => {
          ev.preventDefault();
          const items = (entries.data?.items ?? []).filter((e) => e.meal === saveMeal).map(({ foodId, name, quantity, unit, servingLabel, grams, nutrients, notes }) => ({ foodId, name, quantity, unit, servingLabel, grams, nutrients, notes }));
          if (await act.run(() => api("/api/v1/fitness/meals", { method: "POST", body: { name: mealName, items } }))) { setSaveMeal(null); void meals.reload(); }
        }}>
          <Field label="Name"><Input required value={mealName} onChange={(e) => setMealName(e.target.value)} /></Field>
          <div className="flex justify-end"><Button>Save</Button></div>
        </form>
      </Dialog>
    </div>
  );
}

function AddFood({ date, target, onDone }: { date: string; target: Adding; onDone: () => void }) {
  const [tab, setTab] = useState<"search" | "mine" | "quick" | "new">("search");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ foods: Food[]; sources: Array<{ source: string; ok: boolean }> } | null>(null);
  const [chosen, setChosen] = useState<Food | null>(null);
  const [scan, setScan] = useState(false);
  const [code, setCode] = useState("");
  const mine = useLoad<{ mine: Food[]; favorites: Food[]; recent: Food[] }>("/api/v1/fitness/foods/mine");
  const act = useAction();

  const search = async () => { const r = await act.run(() => api<{ foods: Food[]; sources: Array<{ source: string; ok: boolean }> }>(`/api/v1/fitness/foods/search?q=${encodeURIComponent(q)}`)); if (r) setResults(r); };
  const lookup = useCallback(async (c: string) => {
    setScan(false);
    const f = await act.run(() => api<Food>(`/api/v1/fitness/foods/barcode/${encodeURIComponent(c)}`));
    if (f) setChosen(f);
  }, [act]);

  if (chosen) return <Portion food={chosen} date={date} target={target} onBack={() => setChosen(null)} onDone={onDone} />;
  return (
    <div className="flex flex-col gap-3">
      <Tabs value={tab} onChange={setTab} options={[{ value: "search", label: "Search" }, { value: "mine", label: "My foods" }, { value: "quick", label: "Quick add" }, { value: "new", label: "New food" }]} />
      <ErrorNote error={act.error} />
      {tab === "search" && (
        <>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
            <Input autoFocus aria-label="Food name" placeholder="Search foods" value={q} onChange={(e) => setQ(e.target.value)} className="flex-1" />
            <Button disabled={act.busy || q.trim().length < 2}>Search</Button>
          </form>
          {scan ? <BarcodeScanner onCode={lookup} onClose={() => setScan(false)} /> : (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code) void lookup(code); }}>
              <Input aria-label="Barcode" inputMode="numeric" placeholder="Barcode" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="flex-1" />
              <Button type="submit" variant="secondary" disabled={!code}>Look up</Button>
              <Button type="button" variant="secondary" onClick={() => setScan(true)}>Scan</Button>
            </form>
          )}
          {results && <FoodList foods={results.foods} onPick={setChosen} />}
          {results?.sources.some((s) => !s.ok) && <p className="text-xs text-muted">Some food databases did not answer; showing what we have.</p>}
          <p className="text-xs text-muted">Food data from Open Food Facts (ODbL) and USDA FoodData Central.</p>
        </>
      )}
      {tab === "mine" && (mine.data ? (
        <>
          {mine.data.favorites.length > 0 && <><h3 className="text-sm font-medium">Favourites</h3><FoodList foods={mine.data.favorites} onPick={setChosen} /></>}
          {mine.data.recent.length > 0 && <><h3 className="text-sm font-medium">Recent</h3><FoodList foods={mine.data.recent} onPick={setChosen} /></>}
          <h3 className="text-sm font-medium">Made by you</h3>
          {mine.data.mine.length ? <FoodList foods={mine.data.mine} onPick={setChosen} /> : <EmptyState>No foods of your own yet.</EmptyState>}
        </>
      ) : <p className="text-sm text-muted">Loading…</p>)}
      {tab === "quick" && <QuickAdd date={date} target={target} onDone={onDone} />}
      {tab === "new" && <NewFood onMade={(f) => setChosen(f)} />}
    </div>
  );
}

function FoodList({ foods, onPick }: { foods: Food[]; onPick: (f: Food) => void }) {
  if (!foods.length) return <EmptyState>No foods found.</EmptyState>;
  return (
    <ul className="flex max-h-72 flex-col overflow-y-auto">
      {foods.map((f) => (
        <li key={f.id}>
          <button onClick={() => onPick(f)} className="flex w-full justify-between gap-2 rounded-lg p-2 text-left hover:bg-surface-raised">
            <span>{f.name}{f.brand && <span className="text-muted"> · {f.brand}</span>}<span className="block text-xs text-muted">{fmtNum(f.per100.kcal)} kcal per 100 {f.liquid ? "ml" : "g"}</span></span>
            <Chip>{f.source === "user" ? "yours" : f.source === "off" ? "Open Food Facts" : "USDA"}</Chip>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Portion({ food, date, target, onBack, onDone }: { food: Food; date: string; target: Adding; onBack: () => void; onDone: () => void }) {
  const [qty, setQty] = useState(food.servings[0] ? 1 : 100);
  const [unit, setUnit] = useState<(typeof UNITS)[number]>(food.servings[0] ? "serving" : food.liquid ? "ml" : "g");
  const [serving, setServing] = useState(food.servings[0]?.label ?? "");
  const [fav, setFav] = useState(food.favorite);
  const act = useAction();
  const servingGrams = food.servings.find((s) => s.label === serving)?.grams ?? null;
  const grams = toGrams(qty, unit, servingGrams);
  const n = useMemo(() => scaleNutrients(food.per100, grams), [food.per100, grams]);
  const add = async () => {
    const body = { date, meal: target.meal, planned: target.planned, foodId: food.id, name: food.name, quantity: qty, unit, servingLabel: unit === "serving" || unit === "piece" ? serving || null : null, grams, nutrients: n };
    if (await act.run(() => api("/api/v1/fitness/food-entries", { method: "POST", body }))) onDone();
  };
  return (
    <div className="flex flex-col gap-3">
      <button className="self-start text-sm underline" onClick={onBack}>Back</button>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{food.name}{food.brand && <span className="font-normal text-muted"> · {food.brand}</span>}</h3>
        <Button variant="ghost" aria-pressed={fav} onClick={async () => { await act.run(() => api(`/api/v1/fitness/foods/${food.id}/favorite`, { method: fav ? "DELETE" : "PUT" })); setFav(!fav); }}>{fav ? "★ Favourite" : "☆ Favourite"}</Button>
      </div>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount"><Input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(Number(e.target.value) || 0)} /></Field>
        <Field label="Unit">
          <Select value={unit === "serving" || unit === "piece" ? `s:${serving}` : unit} onChange={(e) => { const v = e.target.value; if (v.startsWith("s:")) { setUnit("serving"); setServing(v.slice(2)); } else setUnit(v as typeof unit); }}>
            <option value={food.liquid ? "ml" : "g"}>{food.liquid ? "ml" : "g"}</option>
            <option value="oz">oz</option>
            {food.servings.map((s) => <option key={s.label} value={`s:${s.label}`}>{s.label} ({s.grams} g)</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-sm tabular-nums">{fmtNum(n.kcal)} kcal · protein {fmtNum(n.protein, 1)} g · carbs {fmtNum(n.carbs, 1)} g · fat {fmtNum(n.fat, 1)} g · fiber {fmtNum(n.fiber, 1)} g</p>
      {food.attribution && <p className="text-xs text-muted">{food.attribution}</p>}
      <div className="flex justify-end"><Button onClick={add} disabled={act.busy || grams <= 0}>{target.planned ? "Plan" : "Add"}</Button></div>
    </div>
  );
}

function NutrientFields({ value, onChange }: { value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {(["kcal", "protein", "carbs", "fat", "fiber"] as const).map((k) => (
        <Field key={k} label={k === "kcal" ? "Calories" : `${k[0].toUpperCase()}${k.slice(1)} (g)`}>
          <Input type="number" min={0} step="any" required={k !== "fiber"} value={value[k] ?? ""} onChange={(e) => onChange({ ...value, [k]: Number(e.target.value) || 0 })} />
        </Field>
      ))}
    </div>
  );
}

function QuickAdd({ date, target, onDone }: { date: string; target: Adding; onDone: () => void }) {
  const [name, setName] = useState("Quick add");
  const [n, setN] = useState<Record<string, number>>({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { date, meal: target.meal, planned: target.planned, name, quantity: 1, unit: "serving", grams: 0, nutrients: n };
      if (await act.run(() => api("/api/v1/fitness/food-entries", { method: "POST", body }))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <NutrientFields value={n} onChange={setN} />
      <div className="flex justify-end"><Button disabled={act.busy}>Add</Button></div>
    </form>
  );
}

function NewFood({ onMade }: { onMade: (f: Food) => void }) {
  const [form, setForm] = useState({ name: "", brand: "", barcode: "", liquid: false, servingLabel: "", servingGrams: "" });
  const [n, setN] = useState<Record<string, number>>({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { name: form.name, brand: form.brand, barcode: form.barcode || null, liquid: form.liquid, per100: n, servings: form.servingLabel && Number(form.servingGrams) > 0 ? [{ label: form.servingLabel, grams: Number(form.servingGrams) }] : [] };
      const f = await act.run(() => api<Food>("/api/v1/fitness/foods", { method: "POST", body }));
      if (f) onMade(f);
    }}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Brand"><Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
        <Field label="Barcode"><Input inputMode="numeric" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value.replace(/\D/g, "") })} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.liquid} onChange={(e) => setForm({ ...form, liquid: e.target.checked })} /> A drink (values per 100 ml)</label>
      <p className="text-sm font-medium">Per 100 {form.liquid ? "ml" : "g"}</p>
      <NutrientFields value={n} onChange={setN} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Serving name"><Input placeholder="1 slice" value={form.servingLabel} onChange={(e) => setForm({ ...form, servingLabel: e.target.value })} /></Field>
        <Field label="Serving grams"><Input type="number" min={0} value={form.servingGrams} onChange={(e) => setForm({ ...form, servingGrams: e.target.value })} /></Field>
      </div>
      <div className="flex justify-end"><Button disabled={act.busy}>Save food</Button></div>
    </form>
  );
}
