"use client";

import Form from "next/form";
import type { ReactNode } from "react";

/** The catalogue filters: a list or checkbox applies as soon as it changes; the search box on Enter. */
export function CatalogueFilterForm({ action, children }: { action: string; children: ReactNode }) {
  return (
    <Form
      action={action}
      role="search"
      className="flex flex-wrap items-end gap-2"
      onChange={(e) => {
        const el = e.target as HTMLElement;
        if (el.tagName === "SELECT" || (el as HTMLInputElement).type === "checkbox") e.currentTarget.requestSubmit();
      }}
    >
      {children}
    </Form>
  );
}
