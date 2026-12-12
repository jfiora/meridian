// Only presentation fields cross this boundary. Protocol quantities and permissions do not.
type Source = "live" | "application" | "mock" | "unavailable";
type Field<T> = { source: Source; value?: T };
type Sales = { month: string; value: number };
type CompanyMetadata = { name?: string; sector?: string; description?: string; revenue?: string };
type Profile = { name?: string; sector?: string; description?: string; city?: string; image?: string; sales?: readonly Sales[]; purpose?: string; team?: string };

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function field<T>(live: T | undefined, app?: T, mock?: T): Field<T> {
  if (live !== undefined) return { source: "live", value: live };
  if (app !== undefined) return { source: "application", value: app };
  if (mock !== undefined) return { source: "mock", value: mock };
  return { source: "unavailable" };
}

export function resolvePresentation(live: CompanyMetadata | null, app?: Profile, fallback?: Profile) {
  // fetchCompany returns null both for absent metadata and for a failed read.
  // Do not treat that ambiguous state as permission to use sample values.
  const mock = live ? fallback : undefined;
  return {
    name: field(text(live?.name), app?.name, mock?.name),
    sector: field(text(live?.sector), app?.sector, mock?.sector),
    description: field(text(live?.description), app?.description, mock?.description),
    city: field(undefined, app?.city, mock?.city),
    image: field(undefined, app?.image, mock?.image),
    revenue: field(text(live?.revenue)),
    sales: field(undefined, app?.sales, mock?.sales),
    purpose: field(undefined, app?.purpose, mock?.purpose),
    team: field(undefined, app?.team, mock?.team),
  };
}

export type NotePresentation = ReturnType<typeof resolvePresentation>;

function salesSeries(value: unknown): Sales[] | undefined {
  if (!Array.isArray(value) || value.length > 36) return;
  const result: Sales[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return;
    const month = text(entry.month);
    if (!month || month.length > 20 || typeof entry.value !== "number" ||
        !Number.isFinite(entry.value) || entry.value < 0 || entry.value > Number.MAX_SAFE_INTEGER / 1000) return;
    result.push({ month, value: entry.value });
  }
  return result;
}

function imageUrl(raw: unknown) {
  if (typeof raw !== "string") return;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Invalid URLs are unavailable. */ }
}

function profileList(value: unknown, label: (entry: Record<string, unknown>) => string | undefined) {
  if (!Array.isArray(value) || value.length > 20) return;
  const entries = value.flatMap(entry => entry && typeof entry === "object" ? label(entry) ?? [] : []);
  return entries.length ? entries.join(" · ") : undefined;
}

export function linkedProfiles(raw: unknown, source: "application" | "mock"): ReadonlyMap<string, Profile> {
  const profiles = new Map<string, Profile>();
  if (!Array.isArray(raw)) return profiles;
  const duplicates = new Set<string>();
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const key = source === "mock" ? row.chainNoteId : row.noteId;
    if (typeof key !== "string" || !/^[a-f0-9]{56}$/.test(key) || duplicates.has(key)) continue;
    if (profiles.has(key)) {
      profiles.delete(key);
      duplicates.add(key);
      continue;
    }
    profiles.set(key, {
      name: text(row.company),
      sector: text(row.sector),
      description: text(row.blurb),
      city: text(row.profile?.city),
      image: imageUrl(row.profile?.image),
      sales: salesSeries(row.revenue),
      purpose: profileList(row.profile?.useOfFunds, entry => {
        const label = text(entry.label);
        return label && typeof entry.pct === "number" && entry.pct >= 0 && entry.pct <= 100
          ? `${label} (${entry.pct}%)` : undefined;
      }),
      team: profileList(row.profile?.team, entry => {
        const name = text(entry.name);
        const role = text(entry.role);
        return name && role ? `${name} (${role})` : undefined;
      }),
    });
  }
  return profiles;
}

export async function loadPresentationProfiles() {
  let application: ReadonlyMap<string, Profile> = new Map();
  let mock: ReadonlyMap<string, Profile> = new Map();
  const endpoint = import.meta.env.VITE_MERIDIAN_PROFILE_API_URL?.trim();
  let applicationFailed = false;
  if (endpoint) {
    try {
      const response = await fetch(new URL("notes", endpoint.replace(/\/?$/, "/")), {
        signal: AbortSignal.timeout(4500),
      });
      if (!response.ok) throw new Error("Company profiles unavailable");
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error("Invalid profile feed");
      application = linkedProfiles(data, "application");
    } catch {
      applicationFailed = true;
    }
  }

  if (import.meta.env.DEV && !applicationFailed &&
      new URLSearchParams(location.search).get("presentation") === "local") {
    try {
      const localModule = "/demo/presentation.local.js";
      const { readLocalProfiles } = await import(/* @vite-ignore */ localModule);
      mock = linkedProfiles(await readLocalProfiles(), "mock");
    } catch {
      // The local adapter and dataset are intentionally optional.
    }
  }
  return { application, mock };
}
