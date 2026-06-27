/**
 * One-shot rebrand for a fork. Run `pnpm fork-setup`.
 *
 * Writes a runtime branding override (~/.round/branding.json, read by
 * lib/branding.ts → window title, metadata, git author, logo) AND patches the
 * build-time files that can't read config at runtime:
 *   - package.json  → name
 *   - electron-builder.yml → appId, productName
 *
 * Structural names (the `round` CLI binary, the `.round/` config dir, `round.db`)
 * are intentionally left alone — they're the framework's stable identifiers.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { DEFAULT_BRANDING, writeBranding, type Branding } from "../lib/branding";

const ROOT = process.cwd();

async function main() {
  const rl = createInterface({ input: stdin, output: stdout });
  const ask = async (label: string, fallback: string) => {
    const a = (await rl.question(`${label} [${fallback}]: `)).trim();
    return a || fallback;
  };

  console.log("\nRebrand this fork. Press enter to keep the default shown in [brackets].\n");

  const appNameLong = await ask("Display name (UI, window title)", DEFAULT_BRANDING.appNameLong);
  const appName = await ask("Short name (npm package, lowercase)", DEFAULT_BRANDING.appName);
  const productName = await ask("OS app / installer name", appNameLong);
  const bundleId = await ask("Bundle id (electron appId, reverse-DNS)", DEFAULT_BRANDING.bundleId);
  const gitAuthorName = await ask("Git commit author name", appNameLong);
  const gitAuthorEmail = await ask("Git commit author email", DEFAULT_BRANDING.gitAuthorEmail);
  const githubRepo = await ask("GitHub repo (org/repo)", DEFAULT_BRANDING.githubRepo);
  const tagline = await ask("Tagline", DEFAULT_BRANDING.tagline);

  rl.close();

  const branding: Branding = {
    appName,
    appNameLong,
    productName,
    bundleId,
    gitAuthorName,
    gitAuthorEmail,
    githubRepo,
    tagline,
    logo: DEFAULT_BRANDING.logo,
  };

  // 1) Runtime override (window title, metadata, git author, logo).
  writeBranding(branding);

  // 2) package.json name (build-time; bin/CLI name left as the framework default).
  const pkgPath = join(ROOT, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string };
  pkg.name = appName;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  // 3) electron-builder.yml appId + productName (build-time).
  const ebPath = join(ROOT, "electron-builder.yml");
  // JSON.stringify yields a double-quoted scalar that's valid YAML, so values
  // with colons/special chars (e.g. "Acme: Capital") don't corrupt the file.
  const eb = readFileSync(ebPath, "utf8")
    .replace(/^appId:.*$/m, `appId: ${JSON.stringify(bundleId)}`)
    .replace(/^productName:.*$/m, `productName: ${JSON.stringify(productName)}`);
  writeFileSync(ebPath, eb);

  console.log(`\n✓ Rebranded to "${appNameLong}".`);
  console.log("  • runtime override → branding.json (Settings → Branding can edit it live)");
  console.log("  • package.json name + electron-builder.yml appId/productName patched");
  console.log("\nNote: the `round` CLI binary, `.round/` dir, and `round.db` are framework");
  console.log("names and were left unchanged. Re-run anytime to adjust.\n");
}

main().catch((err) => {
  console.error("fork-setup failed:", err?.message ?? err);
  process.exit(1);
});
