import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { metadata, viewport } from "@/app/layout";

const PROJECT_ROOT = process.cwd();

function read(relativePath: string): string {
  return readFileSync(path.resolve(PROJECT_ROOT, relativePath), "utf8");
}

interface IconEntry {
  url: string;
  sizes?: string;
}

function asArray(value: IconEntry | IconEntry[] | undefined): IconEntry[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function pngSize(relativePath: string): { width: number; height: number } {
  const absolutePath = path.resolve(
    PROJECT_ROOT,
    relativePath.startsWith("/") ? `public${relativePath}` : relativePath,
  );
  expect(existsSync(absolutePath), `${relativePath} should exist`).toBe(true);

  const buffer = readFileSync(absolutePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  expect(buffer.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

describe("phone-width presentation rules are pinned as a source contract (OKR-2)", () => {
  const css = read("src/app/globals.css");

  it("keeps every text control at 16px so iOS does not zoom on focus", () => {
    expect(css).toMatch(
      /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="range"\]\)\s*,\s*select:not\(\[hidden\]\)\s*,\s*textarea:not\(\[hidden\]\)\s*\{[^}]*font-size:\s*1rem;?/s,
    );
    // Attribute-selector specificity must beat a `.text-sm` utility.
    expect(css).not.toMatch(/:\s*[^;{}\n]*!important/);
  });

  it("gives buttons and selects a 44px floor on phones only", () => {
    expect(css).toMatch(/@media\s*\(max-width:\s*639\.98px\)\s*\{/);
    expect(css).toMatch(
      /button\s*,\s*\[role="button"\]\s*,\s*input\[type="submit"\]\s*,\s*input\[type="button"\]\s*,\s*select\s*\{[^}]*min-height:\s*2\.75rem;?/s,
    );
  });

  it("wraps long tokens globally instead of widening the page", () => {
    expect(css).toMatch(/body\s*\{[^}]*overflow-wrap:\s*break-word;?/s);
  });

  it("ships no service worker that could cache clinical pages", () => {
    expect(css).not.toContain("serviceWorker");
    expect(read("src/components/portal-shell.tsx")).not.toContain(
      "serviceWorker",
    );
    expect(read("src/app/layout.tsx")).not.toContain("serviceWorker");
  });
});

describe("installable shell (OKR-2)", () => {
  it("describes the clinic as a standalone web app", () => {
    expect(manifest()).toMatchObject({
      id: "/",
      name: "Small Clinic Portal",
      short_name: "Clinic Portal",
      start_url: "/",
      scope: "/",
      lang: "en",
      display: "standalone",
      theme_color: "#0f766e",
      background_color: "#f8fafc",
    });
    expect(manifest().description).toContain("Appointment, consultation");
    // No orientation lock: staff queues stay usable on a landscape tablet.
    expect(manifest()).not.toHaveProperty("orientation");
  });

  it("declares 192px, 512px, and maskable icons that exist at those sizes", () => {
    expect(manifest().icons).toHaveLength(3);

    for (const icon of manifest().icons ?? []) {
      const [width, height] = String(icon.sizes).split("x").map(Number);
      expect(pngSize(String(icon.src))).toEqual({ width, height });
      expect(icon.type).toBe("image/png");
    }

    expect(manifest().icons?.map((icon) => icon.purpose)).toEqual([
      "any",
      "any",
      "maskable",
    ]);
  });

  it("links the manifest, apple icon, and theme colour from the document head", () => {
    expect(metadata.manifest).toBe("/manifest.webmanifest");
    expect(metadata.applicationName).toBe("Small Clinic Portal");
    expect(metadata.appleWebApp).toMatchObject({
      capable: true,
      title: "Clinic Portal",
    });

    const icons = metadata.icons as {
      icon?: IconEntry | IconEntry[];
      apple?: IconEntry | IconEntry[];
    };
    expect(asArray(icons.icon)[0]).toMatchObject({
      url: "/icons/icon-192.png",
      sizes: "192x192",
    });
    expect(asArray(icons.apple)[0]).toMatchObject({
      url: "/icons/apple-touch-icon.png",
      sizes: "180x180",
    });
    expect(pngSize("/icons/apple-touch-icon.png")).toEqual({
      width: 180,
      height: 180,
    });

    expect(viewport).toMatchObject({
      width: "device-width",
      initialScale: 1,
      themeColor: "#0f766e",
    });
    // Pinch-zoom must stay available.
    expect(viewport).not.toHaveProperty("maximumScale");
    expect(viewport).not.toHaveProperty("userScalable");
  });
});

describe("15-minute free-tier runbook (OKR-2)", () => {
  const readme = read("README.md");

  it("covers the local path from clone to a seeded running app", () => {
    for (const needle of [
      "npm install",
      "cp .env.example .env.local",
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "npm run seed",
      "npm run seed:check",
      "npm run dev",
      "ClinicPass123!",
    ]) {
      expect(readme).toContain(needle);
    }
  });

  it("lists every migration in apply order", () => {
    for (let index = 1; index <= 8; index += 1) {
      expect(readme).toContain(`000${index}_`);
    }
    expect(readme.indexOf("0001_init.sql")).toBeLessThan(
      readme.indexOf("0008_guard_lab_order_completion.sql"),
    );
    expect(readme).toContain("supabase db push");
  });

  it("covers verification, deployment, and the free-tier caveats", () => {
    for (const needle of [
      "npm run verify",
      "Vercel",
      "/api/health",
      "7 days",
      "500 MB database",
      "1 GB file storage",
      "signed URLs",
      "Troubleshooting",
    ]) {
      expect(readme).toContain(needle);
    }
  });
});

describe("pre-deploy gate (OKR-1)", () => {
  it("chains typecheck, lint, tests, then build with && so the first failure stops it", () => {
    const pkg = JSON.parse(read("package.json")) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.verify).toBe(
      "npm run typecheck && npm run lint && npm test && npm run build",
    );
  });

  it("keeps a regenerable source beside the committed icons", () => {
    const svg = read("public/icons/icon.svg");
    expect(svg).toContain("<svg");
    expect(svg).toContain("#0f766e");
  });
});
