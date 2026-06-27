"use client";

import { useState, useTransition } from "react";
import { Check, ExternalLink, Mail, PenLine, Star, Trash2, UserPlus, X } from "lucide-react";

import {
  addContact,
  removeContact,
  setPrimaryContact,
  updateContact,
  type ContactInput,
} from "@/app/(app)/crm/pipeline/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { FieldLabel } from "./_field";
import type { InvestorDetail } from "./investor-sheet";

type Contact = InvestorDetail["contacts"][number];

/**
 * The org's people — the structured replacement for the old free-text Contact
 * field. Each person is a row (name · role · email · LinkedIn) with a primary
 * star, inline edit, and remove; an add form sits at the bottom. Founder-direct
 * like the other profile edits (their click is the approval).
 */
export function PeopleSection({
  investorId,
  contacts,
  refresh,
}: {
  investorId: number;
  contacts: Contact[];
  refresh: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <div className="col-span-2 flex flex-col gap-1.5">
      <FieldLabel>People</FieldLabel>

      {contacts.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">No people yet.</p>
      )}

      <div className="flex flex-col gap-1">
        {contacts.map((c) =>
          editingId === c.id ? (
            <ContactForm
              key={c.id}
              initial={c}
              pending={pending}
              onCancel={() => setEditingId(null)}
              onSubmit={(input) =>
                startTransition(async () => {
                  await updateContact(c.id, input);
                  setEditingId(null);
                  refresh();
                })
              }
            />
          ) : (
            <ContactRow
              key={c.id}
              contact={c}
              pending={pending}
              onEdit={() => setEditingId(c.id)}
              onMakePrimary={() =>
                startTransition(async () => {
                  await setPrimaryContact(c.id);
                  refresh();
                })
              }
              onRemove={() =>
                startTransition(async () => {
                  await removeContact(c.id);
                  refresh();
                })
              }
            />
          ),
        )}
      </div>

      {adding ? (
        <ContactForm
          pending={pending}
          onCancel={() => setAdding(false)}
          onSubmit={(input) =>
            startTransition(async () => {
              await addContact(investorId, input);
              setAdding(false);
              refresh();
            })
          }
        />
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="h-8 justify-start gap-1.5 self-start"
          onClick={() => setAdding(true)}
        >
          <UserPlus className="size-3.5" /> Add person
        </Button>
      )}
    </div>
  );
}

function ContactRow({
  contact,
  pending,
  onEdit,
  onMakePrimary,
  onRemove,
}: {
  contact: Contact;
  pending: boolean;
  onEdit: () => void;
  onMakePrimary: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50">
      <button
        type="button"
        onClick={onMakePrimary}
        disabled={pending}
        title={contact.primary ? "Primary contact" : "Make primary"}
        aria-label={contact.primary ? "Primary contact" : "Make primary"}
        className="shrink-0"
      >
        <Star
          className={`size-3.5 ${contact.primary ? "fill-primary text-primary" : "text-muted-foreground/40 hover:text-muted-foreground"}`}
        />
      </button>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-foreground">
          {contact.name}
          {contact.role && <span className="text-muted-foreground"> · {contact.role}</span>}
        </p>
        {contact.email && (
          <a
            href={`mailto:${contact.email}`}
            className="truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            {contact.email}
          </a>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        {contact.email && (
          <a
            href={`mailto:${contact.email}`}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Email"
          >
            <Mail className="size-3.5" />
          </a>
        )}
        {contact.linkedin && (
          <a
            href={contact.linkedin}
            target="_blank"
            rel="noreferrer"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="LinkedIn"
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
        <button
          type="button"
          onClick={onEdit}
          disabled={pending}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Edit"
        >
          <PenLine className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={pending}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
          title="Remove"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Small inline add/edit form — name (required) + role + email. */
function ContactForm({
  initial,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: Contact;
  pending: boolean;
  onSubmit: (input: ContactInput) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [role, setRole] = useState(initial?.role ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [linkedin, setLinkedin] = useState(initial?.linkedin ?? "");

  function submit() {
    if (!name.trim()) return;
    onSubmit({ name, role, email, linkedin });
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-muted/30 p-2">
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") onCancel();
          }}
          className="h-8 text-sm"
        />
        <Input
          placeholder="Role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="h-8 w-40 shrink-0 text-sm"
        />
      </div>
      <div className="flex items-center gap-2">
        <Input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") onCancel();
          }}
          className="h-8 text-sm"
        />
        <Input
          placeholder="LinkedIn URL"
          value={linkedin}
          onChange={(e) => setLinkedin(e.target.value)}
          className="h-8 text-sm"
        />
        <Button
          size="sm"
          variant="outline"
          className="h-8 shrink-0"
          disabled={pending || !name.trim()}
          onClick={submit}
          title="Save"
        >
          <Check className="size-3.5" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-8 shrink-0"
          onClick={onCancel}
          title="Cancel"
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
