import { apiOrigin, learnOrigin } from "@/lib/auth";

export type Probe = {
  name: string;
  ok: boolean;
  status: number | null;
  error?: string;
};

export type LearningHealth = {
  ok: boolean;
  host: string;
  probes: { catalog: Probe; account: Probe; progress: Probe; config: Probe };
  checkedAt: string;
};

async function probe(name: string, url: string, requireD1 = false): Promise<Probe> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => null);
    const d1Ok = !requireD1 || body?.d1 === "ok";
    return { name, ok: res.ok && body?.status === "ok" && d1Ok, status: res.status };
  } catch (error) {
    return {
      name,
      ok: false,
      status: null,
      error: error instanceof Error ? error.message : "Request failed",
    };
  }
}

/** Live Platform probes for the Learner web contract: catalog, account, progress, config. */
export async function getLearningHealth(): Promise<LearningHealth> {
  const origin = apiOrigin();
  const [catalog, account, progress, config] = await Promise.all([
    probe("catalog", `${origin}/app/v1/catalog/health`),
    probe("account", `${origin}/app/v1/account/health`, true),
    probe("progress", `${origin}/app/v1/progress/health`, true),
    probe("config", `${origin}/app/v1/config`),
  ]);

  return {
    ok: catalog.ok && account.ok && progress.ok && config.ok,
    host: new URL(learnOrigin()).hostname,
    probes: { catalog, account, progress, config },
    checkedAt: new Date().toISOString(),
  };
}
