import "server-only";
import type { FoodInput, Nutrients } from "@/contract/fitness";

/**
 * Public nutrition data (docs/adr/0015). Open Food Facts (ODbL, no key) and
 * USDA FoodData Central (public domain, needs USDA_API_KEY). Only the search
 * words or the barcode leave the server; nothing about the person is sent.
 */

export type ProviderFood = Omit<FoodInput, "ingredients" | "notes"> & { externalId: string };
export type FoodSource = {
  id: "off" | "usda";
  attribution: string;
  enabled(): boolean;
  search(q: string): Promise<ProviderFood[]>;
  barcode(code: string): Promise<ProviderFood | null>;
};

const TIMEOUT_MS = 5000;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`food source responded ${res.status}`);
  return res.json();
}

const n = (v: unknown) => {
  const x = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 10) / 10 : null;
};
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// --- Open Food Facts -----------------------------------------------------------------

type OffProduct = { code?: string; product_name?: string; brands?: string; nutriments?: Record<string, unknown>; serving_quantity?: unknown; serving_size?: string };
const OFF_FIELDS = "code,product_name,brands,nutriments,serving_quantity,serving_size";

function offFood(p: OffProduct): ProviderFood | null {
  const m = p.nutriments ?? {};
  const kcal = n(m["energy-kcal_100g"]) ?? (n(m["energy_100g"]) != null ? Math.round(n(m["energy_100g"])! / 4.184) : null);
  const name = clean(p.product_name, 120);
  if (!p.code || !name || kcal == null) return null;
  const per100: Nutrients = {
    kcal,
    protein: n(m.proteins_100g) ?? 0,
    carbs: n(m.carbohydrates_100g) ?? 0,
    fat: n(m.fat_100g) ?? 0,
    fiber: n(m.fiber_100g) ?? 0,
  };
  if (n(m.sugars_100g) != null) per100.sugar = n(m.sugars_100g)!;
  const sodium = Number(m.sodium_100g);
  if (m.sodium_100g != null && Number.isFinite(sodium) && sodium >= 0) per100.sodiumMg = Math.round(sodium * 1000);
  const serving = n(p.serving_quantity);
  return {
    externalId: p.code,
    name,
    brand: clean(p.brands?.split(",")[0], 80),
    barcode: /^\d{6,14}$/.test(p.code) ? p.code : null,
    per100,
    servings: serving ? [{ label: clean(p.serving_size, 40) || "1 serving", grams: serving }] : [],
    state: "any",
    liquid: /ml|cl|l\b/i.test(p.serving_size ?? ""),
  };
}

function offHeaders() {
  // Open Food Facts asks clients to identify themselves; the contact is the
  // operator's, set in OFF_CONTACT, never a customer's.
  const contact = process.env.OFF_CONTACT?.trim();
  return { "user-agent": `SarvixCore/1.0${contact ? ` (${contact})` : ""}` };
}

export const openFoodFacts: FoodSource = {
  id: "off",
  attribution: "Open Food Facts (ODbL)",
  enabled: () => process.env.OFF_DISABLED !== "1",
  async search(q) {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=20&fields=${OFF_FIELDS}`;
    const data = (await getJson(url, offHeaders())) as { products?: OffProduct[] } | null;
    return (data?.products ?? []).map(offFood).filter((f): f is ProviderFood => f != null);
  },
  async barcode(code) {
    const data = (await getJson(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`, offHeaders())) as { status?: number; product?: OffProduct } | null;
    return data?.status === 1 && data.product ? offFood({ ...data.product, code: data.product.code ?? code }) : null;
  },
};

// --- USDA FoodData Central -------------------------------------------------------------

type UsdaFood = { fdcId?: number; description?: string; brandOwner?: string; brandName?: string; gtinUpc?: string; dataType?: string; servingSize?: number; servingSizeUnit?: string; foodNutrients?: Array<{ nutrientNumber?: string; nutrientId?: number; value?: number; unitName?: string }> };
const NUTRIENT = { kcal: ["208", 1008], protein: ["203", 1003], carbs: ["205", 1005], fat: ["204", 1004], fiber: ["291", 1079], sugar: ["269", 2000], sodium: ["307", 1093] } as const;

function usdaFood(f: UsdaFood): ProviderFood | null {
  const get = (k: keyof typeof NUTRIENT) => {
    const [num, id] = NUTRIENT[k];
    const hit = f.foodNutrients?.find((x) => x.nutrientNumber === num || x.nutrientId === id);
    return hit && (k !== "kcal" || hit.unitName?.toUpperCase() !== "KJ") ? n(hit.value) : null;
  };
  const name = clean(f.description, 120);
  const kcal = get("kcal");
  if (!f.fdcId || !name || kcal == null) return null;
  const per100: Nutrients = { kcal, protein: get("protein") ?? 0, carbs: get("carbs") ?? 0, fat: get("fat") ?? 0, fiber: get("fiber") ?? 0 };
  if (get("sugar") != null) per100.sugar = get("sugar")!;
  if (get("sodium") != null) per100.sodiumMg = get("sodium")!;
  const grams = f.servingSizeUnit && /^(g|ml)$/i.test(f.servingSizeUnit) ? n(f.servingSize) : null;
  const lower = name.toLowerCase();
  return {
    externalId: String(f.fdcId),
    name: name.charAt(0) + name.slice(1).toLowerCase(),
    brand: clean(f.brandName ?? f.brandOwner, 80),
    barcode: f.gtinUpc && /^\d{6,14}$/.test(f.gtinUpc) ? f.gtinUpc : null,
    per100,
    servings: grams ? [{ label: `${grams} ${f.servingSizeUnit!.toLowerCase()}`, grams }] : [],
    state: /\bcooked|boiled|baked|roasted|fried|grilled\b/.test(lower) ? "cooked" : /\braw\b/.test(lower) ? "raw" : "any",
    liquid: f.servingSizeUnit?.toLowerCase() === "ml",
  };
}

const usdaUrl = (q: string, types: string) =>
  `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(process.env.USDA_API_KEY ?? "")}&query=${encodeURIComponent(q)}&pageSize=20&dataType=${encodeURIComponent(types)}`;

export const usda: FoodSource = {
  id: "usda",
  attribution: "USDA FoodData Central",
  enabled: () => Boolean(process.env.USDA_API_KEY),
  async search(q) {
    const data = (await getJson(usdaUrl(q, "Foundation,SR Legacy,Branded"))) as { foods?: UsdaFood[] } | null;
    return (data?.foods ?? []).map(usdaFood).filter((f): f is ProviderFood => f != null);
  },
  async barcode(code) {
    const data = (await getJson(usdaUrl(code, "Branded"))) as { foods?: UsdaFood[] } | null;
    const hit = data?.foods?.find((f) => f.gtinUpc?.replace(/^0+/, "") === code.replace(/^0+/, ""));
    return hit ? usdaFood(hit) : null;
  },
};

export const FOOD_SOURCES: Record<"off" | "usda", FoodSource> = { off: openFoodFacts, usda };
