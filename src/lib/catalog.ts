import { apiOrigin } from "@/lib/auth";
import { parseLearningPath, type CurriculumUnit } from "@/lib/learning-path";

type CatalogDataset = {
  id?: string;
  fileName?: string;
  url?: string;
  kind?: string;
};

type CatalogManifest = {
  formatVersion?: number;
  datasets?: Record<string, CatalogDataset>;
};

/** Prefer Forro Academy keys that native clients and the live Worker already publish. */
const FORRO_LEARNING_PATH_KEYS = [
  "forro/santome_lessons",
  "santome_lessons",
  "forro/learning_path",
  "forro/learning_path.json",
  "sao_tome_and_principe/forro/learning_path",
] as const;

function catalogFetch(url: string) {
  return fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
}

/** Only follow Platform catalog URLs on the configured API origin. */
export function isTrustedCatalogUrl(url: string, origin = apiOrigin()): boolean {
  try {
    const parsed = new URL(url);
    const expected = new URL(origin);
    return parsed.protocol === expected.protocol &&
      parsed.host === expected.host &&
      parsed.pathname.startsWith("/app/v1/catalog/") &&
      !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Keep Academy resolution on Forro packs; never follow another language’s learning_path. */
export function isForroLearningPathUrl(url: string, origin = apiOrigin()): boolean {
  if (!isTrustedCatalogUrl(url, origin)) return false;
  try {
    const path = new URL(url).pathname;
    return path === "/app/v1/catalog/forro/learning_path.json" ||
      path === "/app/v1/catalog/sao_tome_and_principe/forro/learning_path.json";
  } catch {
    return false;
  }
}

export async function fetchCatalogManifest(): Promise<CatalogManifest> {
  const response = await catalogFetch(`${apiOrigin()}/app/v1/catalog/manifest.json`);
  if (!response.ok) throw new Error(`Catalog manifest unavailable (${response.status})`);
  const body = await response.json() as CatalogManifest;
  if (!body || typeof body !== "object" || !body.datasets || typeof body.datasets !== "object") {
    throw new Error("Catalog manifest invalid");
  }
  if (typeof body.formatVersion === "number" && (body.formatVersion < 1 || body.formatVersion > 1)) {
    throw new Error("Catalog manifest unsupported");
  }
  return body;
}

/** Resolve the published Forro Academy pack URL from the Worker manifest. */
export function resolveForroLearningPathUrl(manifest: CatalogManifest, origin = apiOrigin()): string | null {
  const datasets = manifest.datasets ?? {};
  for (const key of FORRO_LEARNING_PATH_KEYS) {
    const entry = datasets[key];
    if (entry?.url && isForroLearningPathUrl(entry.url, origin)) return entry.url;
  }
  for (const [key, entry] of Object.entries(datasets)) {
    if (!entry || typeof entry !== "object") continue;
    if (!key.startsWith("forro/") && key !== "santome_lessons" && !key.startsWith("sao_tome_and_principe/forro/")) {
      continue;
    }
    const fileName = entry.fileName ?? "";
    const id = entry.id ?? "";
    if ((fileName === "learning_path.json" || id === "santome_lessons" || id === "learning_path") &&
        entry.url && isForroLearningPathUrl(entry.url, origin)) {
      return entry.url;
    }
  }
  return null;
}

/**
 * Load the Forro Academy curriculum through the same Platform catalog contract
 * native apps use: manifest first, then the published learning_path pack.
 */
export async function fetchForroCurriculum(): Promise<CurriculumUnit[]> {
  const origin = apiOrigin();
  let packUrl = `${origin}/app/v1/catalog/forro/learning_path.json`;
  try {
    const manifest = await fetchCatalogManifest();
    packUrl = resolveForroLearningPathUrl(manifest, origin) ?? packUrl;
  } catch {
    // Manifest outage must not hide a still-reachable learning_path pack.
  }
  const response = await catalogFetch(packUrl);
  if (!response.ok) {
    throw new Error(`Catalog unavailable (${response.status})`);
  }
  return parseLearningPath(await response.json());
}
