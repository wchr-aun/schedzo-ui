"use client";

import { useState } from "react";

type PageSize = { total: number; limit: number };

/** Remember the last loaded total and limit so pagination stays usable while a page loads or fails. */
export function usePageSize(page: PageSize | undefined): PageSize | null {
  const [size, setSize] = useState<PageSize | null>(null);
  if (page && (page.total !== size?.total || page.limit !== size?.limit)) {
    const next = { total: page.total, limit: page.limit };
    setSize(next);
    return next;
  }
  return size;
}
