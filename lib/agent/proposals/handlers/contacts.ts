import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "../../../../db";
import { contacts } from "../../../../db/schema";
import { diffPatch, newRows } from "../format";
import { clearPrimaryContacts, nowIso, syncProfile, trimOrNull } from "../shared";
import type { ProposalHandler } from "../types";

/**
 * `contacts.*` — a person at an org (partner, angel, member). The org stays the
 * investor row; this is just someone to reach there. `source: "exa"` marks an
 * enrichment-discovered person (surfaced with an Exa provenance chip).
 */

/** Whitelisted patchable contact columns (never id/investorId/createdAt). */
const CONTACT_FIELDS = ["name", "email", "role", "linkedin", "xHandle", "phone", "notes", "primary"] as const;

const ContactAddSchema = z.object({
  contact: z
    .object({
      investorId: z.number(),
      name: z.string().trim().min(1),
      email: z.string().nullish(),
      role: z.string().nullish(),
      linkedin: z.string().nullish(),
      xHandle: z.string().nullish(),
      phone: z.string().nullish(),
      notes: z.string().nullish(),
      primary: z.boolean().optional(),
      source: z.string().nullish(),
    })
    .passthrough(),
});
type ContactAdd = z.infer<typeof ContactAddSchema>;

const ContactUpdateSchema = z.object({
  id: z.number(),
  patch: z.record(z.string(), z.unknown()),
});
type ContactUpdate = z.infer<typeof ContactUpdateSchema>;

/** investorId of the contact a `contacts.update`/`remove` touches (db lookup). */
function contactInvestorId(id: number | undefined): number | null {
  if (id == null) return null;
  return db.select({ investorId: contacts.investorId }).from(contacts).where(eq(contacts.id, id)).get()
    ?.investorId ?? null;
}

/** updatedAt of the contact a proposal touches (null when the id is missing). */
function contactUpdatedAt(id: number | undefined): string | null {
  if (id == null) return null;
  return db.select().from(contacts).where(eq(contacts.id, id)).get()?.updatedAt ?? null;
}

export const contactsAddHandler: ProposalHandler<ContactAdd> = {
  kind: "contacts.add",
  label: "New contact",
  schema: ContactAddSchema,
  apply: (p) => {
    const c = p.contact;
    if (c.primary) clearPrimaryContacts(c.investorId);
    const [created] = db
      .insert(contacts)
      .values({
        investorId: c.investorId,
        name: c.name.trim(),
        email: trimOrNull(c.email),
        role: trimOrNull(c.role),
        linkedin: trimOrNull(c.linkedin),
        xHandle: trimOrNull(c.xHandle),
        phone: trimOrNull(c.phone),
        notes: trimOrNull(c.notes),
        primary: Boolean(c.primary),
        source: c.source ?? "claude",
      })
      .returning({ id: contacts.id })
      .all();
    syncProfile(c.investorId);
    return `Added contact #${created.id} (${c.name.trim()}).`;
  },
  provenance: (p) => (p.contact?.source === "exa" ? "exa" : null),
  changes: (p) => newRows((p.contact as Record<string, unknown>) ?? {}, ["investorId", "source"]),
  investorId: (p) => p.contact?.investorId ?? null,
};

export const contactsUpdateHandler: ProposalHandler<ContactUpdate> = {
  kind: "contacts.update",
  label: "Contact update",
  schema: ContactUpdateSchema,
  apply: (p) => {
    const row = db.select().from(contacts).where(eq(contacts.id, p.id)).get();
    if (!row) throw new Error(`contacts.update: contact #${p.id} not found`);
    const patch = p.patch;
    const next: Record<string, unknown> = { updatedAt: nowIso() };
    for (const key of CONTACT_FIELDS) {
      if (patch[key] === undefined) continue;
      if (key === "primary") {
        next.primary = Boolean(patch.primary);
      } else if (key === "name") {
        const name = String(patch.name).trim();
        if (!name) throw new Error("contacts.update: name cannot be empty");
        next.name = name;
      } else {
        next[key] = trimOrNull(patch[key]);
      }
    }
    if (patch.primary) clearPrimaryContacts(row.investorId);
    db.update(contacts).set(next).where(eq(contacts.id, p.id)).run();
    syncProfile(row.investorId);
    return `Updated contact #${p.id}.`;
  },
  changes: (p) => {
    const current =
      p.id == null
        ? undefined
        : (db.select().from(contacts).where(eq(contacts.id, p.id)).get() as
            | Record<string, unknown>
            | undefined);
    return diffPatch(p.patch ?? {}, current);
  },
  touchedUpdatedAt: (p) => contactUpdatedAt(p.id),
  investorId: (p) => contactInvestorId(p.id),
};

export const contactsRemoveHandler: ProposalHandler<{ id: number }> = {
  kind: "contacts.remove",
  label: "Remove contact",
  schema: z.object({ id: z.number() }),
  apply: (p) => {
    const row = db.select().from(contacts).where(eq(contacts.id, p.id)).get();
    if (!row) throw new Error(`contacts.remove: contact #${p.id} not found`);
    db.delete(contacts).where(eq(contacts.id, p.id)).run();
    syncProfile(row.investorId);
    return `Removed contact #${p.id} (${row.name}).`;
  },
  touchedUpdatedAt: (p) => contactUpdatedAt(p.id),
  investorId: (p) => contactInvestorId(p.id),
};
