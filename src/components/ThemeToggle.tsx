"use client";

import { MoonIcon, SunIcon } from "./icons";

const STORAGE_KEY = "krikbuzz.theme";

export function ThemeToggle() {
  function toggle(): void {
    const root = document.documentElement;
    const nextDark = !root.classList.contains("dark");
    root.classList.toggle("dark", nextDark);
    try {
      window.localStorage.setItem(STORAGE_KEY, nextDark ? "dark" : "light");
    } catch {
      // storage can be blocked; the class toggle still works for this visit
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle light or dark theme"
      title="Toggle light or dark theme"
      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-muted transition hover:border-line2 hover:text-ink"
    >
      <SunIcon width={17} height={17} className="hidden dark:block" />
      <MoonIcon width={17} height={17} className="block dark:hidden" />
    </button>
  );
}
