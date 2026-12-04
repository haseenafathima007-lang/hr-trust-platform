"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const KEY = "hrtrust.present";

/**
 * Projector mode: `?present=1` turns on large text and hides development-only UI (`.dev-only`) for
 * the rest of the browser session; `?present=0` turns it off.
 */
export function PresentMode() {
  const params = useSearchParams();
  const pathname = usePathname();
  useEffect(() => {
    const flag = params.get("present");
    try {
      if (flag === "1") sessionStorage.setItem(KEY, "1");
      if (flag === "0") sessionStorage.removeItem(KEY);
      document.documentElement.classList.toggle(
        "present",
        sessionStorage.getItem(KEY) === "1",
      );
    } catch {
      document.documentElement.classList.toggle("present", flag === "1");
    }
  }, [params, pathname]);
  return null;
}
