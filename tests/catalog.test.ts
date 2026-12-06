import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import {
  fetchCatalogManifest,
  fetchForroCurriculum,
  isForroLearningPathUrl,
  isTrustedCatalogUrl,
  resolveForroLearningPathUrl,
} from "@/lib/catalog";

const entries = [{
  id: "fixture-1", unit_number: 1, level_number: 1, forro_text: "Ola", translation_en: "Hello",
}];
let fetcher: Mock<typeof fetch>;

beforeEach(() => {
  vi.stubEnv("API_ORIGIN", "https://api.example.test");
  fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("only trusts Platform catalog URLs on the configured API origin", () => {
  expect(isTrustedCatalogUrl("https://api.example.test/app/v1/catalog/forro/learning_path.json")).toBe(true);
  expect(isTrustedCatalogUrl("https://evil.invalid/app/v1/catalog/forro/learning_path.json")).toBe(false);
  expect(isTrustedCatalogUrl("https://api.example.test/app/v1/account/health")).toBe(false);
  expect(isForroLearningPathUrl("https://api.example.test/app/v1/catalog/forro/learning_path.json")).toBe(true);
  expect(isForroLearningPathUrl("https://api.example.test/app/v1/catalog/cabo_verde/learning_path.json")).toBe(false);
});

it("resolves the Forro Academy pack from the published manifest", () => {
  const url = resolveForroLearningPathUrl({
    formatVersion: 1,
    datasets: {
      "forro/santome_lessons": {
        id: "santome_lessons",
        fileName: "learning_path.json",
        url: "https://api.example.test/app/v1/catalog/forro/learning_path.json",
      },
    },
  }, "https://api.example.test");
  expect(url).toBe("https://api.example.test/app/v1/catalog/forro/learning_path.json");
});

it("never follows another language learning_path from the manifest", () => {
  const url = resolveForroLearningPathUrl({
    formatVersion: 1,
    datasets: {
      "cabo_verde/learning_path": {
        id: "learning_path",
        fileName: "learning_path.json",
        url: "https://api.example.test/app/v1/catalog/cabo_verde/learning_path.json",
      },
      "angolar/learning_path": {
        id: "learning_path",
        fileName: "learning_path.json",
        url: "https://api.example.test/app/v1/catalog/angolar/learning_path.json",
      },
    },
  }, "https://api.example.test");
  expect(url).toBeNull();
});

it("loads curriculum through the Worker manifest then the learning_path pack", async () => {
  fetcher.mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith("/manifest.json")) {
      return Response.json({
        formatVersion: 1,
        datasets: {
          "forro/santome_lessons": {
            id: "santome_lessons",
            fileName: "learning_path.json",
            url: "https://api.example.test/app/v1/catalog/forro/learning_path.json",
          },
          "forro/dictionary": {
            id: "dictionary",
            fileName: "dictionary.json",
            url: "https://api.example.test/app/v1/catalog/forro/dictionary.json",
          },
        },
      });
    }
    if (url.endsWith("learning_path.json")) return Response.json({ entries });
    throw new Error(`Unexpected URL ${url}`);
  });
  const units = await fetchForroCurriculum();
  expect(units[0]?.levels[0]?.phrases[0]?.forro).toBe("Ola");
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
    "https://api.example.test/app/v1/catalog/manifest.json",
    "https://api.example.test/app/v1/catalog/forro/learning_path.json",
  ]);
});

it("falls back to the learning_path pack when the manifest is unavailable", async () => {
  fetcher.mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith("/manifest.json")) return new Response("missing", { status: 503 });
    if (url.endsWith("learning_path.json")) return Response.json({ entries });
    throw new Error(`Unexpected URL ${url}`);
  });
  expect((await fetchForroCurriculum())[0]?.levels[0]?.phrases[0]?.forro).toBe("Ola");
});

it("rejects an invalid manifest body", async () => {
  fetcher.mockResolvedValue(Response.json({ formatVersion: 1 }));
  await expect(fetchCatalogManifest()).rejects.toThrow(/invalid/i);
});
