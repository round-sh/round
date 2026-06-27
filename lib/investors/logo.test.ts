import assert from "node:assert/strict";

import { domainOf, extensionFor, linkedinHandle, looksLikeImage } from "./logo";

/**
 * Unit tests for the pure, network-free helpers behind investor mark sourcing.
 * Run with: pnpm tsx lib/investors/logo.test.ts
 */
let passed = 0;
function check(actual: unknown, expected: unknown, label: string) {
  assert.deepEqual(actual, expected, label);
  passed += 1;
}

// linkedinHandle — only personal /in/ profiles yield a handle.
check(linkedinHandle("https://www.linkedin.com/in/johnsmith"), "johnsmith", "in/ profile");
check(linkedinHandle("https://linkedin.com/in/jane-doe-123/"), "jane-doe-123", "trailing slash");
check(linkedinHandle("https://www.linkedin.com/in/foo?utm=x"), "foo", "strips query");
check(linkedinHandle("https://www.linkedin.com/company/acme"), null, "company page is not a handle");
check(linkedinHandle("https://example.com"), null, "non-linkedin url");
check(linkedinHandle(null), null, "null url");
check(linkedinHandle(undefined), null, "undefined url");

// domainOf — bare host, www-stripped, denylist-filtered.
check(domainOf("https://www.conviction.com/team"), "conviction.com", "strips scheme/www/path");
check(domainOf("Conviction.COM"), "conviction.com", "lowercased, schemeless");
check(domainOf("https://www.linkedin.com/in/foo"), null, "linkedin is denylisted");
check(domainOf("https://x.com/acme"), null, "x.com is denylisted");
check(domainOf("https://sub.crunchbase.com/x"), null, "denylist matches subdomains");
check(domainOf("notadomain"), null, "no dot is not a domain");
check(domainOf(null), null, "null url");

// looksLikeImage — size floor, magic bytes, and SVG handling by mode.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]);
const ico = Buffer.concat([Buffer.from([0x00, 0x00, 0x01, 0x00]), Buffer.alloc(200)]);
const svgBytes = Buffer.from(`<svg xmlns="...">${"x".repeat(200)}</svg>`);
const tiny = Buffer.alloc(50);

check(looksLikeImage(png, "", false), true, "png magic bytes");
check(looksLikeImage(jpg, "", false), true, "jpg magic bytes");
check(looksLikeImage(ico, "image/x-icon", false), true, "ico magic bytes");
check(looksLikeImage(tiny, "image/png", false), false, "under the 100-byte floor is a miss");
check(looksLikeImage(svgBytes, "image/svg+xml", true), false, "favicon-mode off → svg rejected for avatars");
check(looksLikeImage(svgBytes, "image/svg+xml", false), true, "favicon SVG icon is accepted");
check(
  looksLikeImage(Buffer.alloc(200), "image/webp", false),
  true,
  "image/* content-type is enough without magic bytes",
);

// extensionFor — unavatar content-type → file extension.
check(extensionFor("image/png"), "png", "png");
check(extensionFor("image/webp"), "webp", "webp");
check(extensionFor("image/jpeg"), "jpg", "jpeg → jpg");
check(extensionFor(""), "jpg", "unknown defaults to jpg");

console.log(`investor-logo: ${passed} assertions passed`);
