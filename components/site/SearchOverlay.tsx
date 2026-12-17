"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CoverImg } from "@/components/site/CoverImg";
import { formatIdr } from "@/lib/format";

// Search button + overlay. Full-screen sheet on phones, centred panel on
// desktop (⌘K / Ctrl+K). Instant results come from /api/search; Enter or
// "See all" goes to /shop?q=…, which uses the same matching rules.

type Result = {
  slug: string;
  title: string;
  artist: string | null;
  meta: string;
  cover: string | null;
  price: number | null;
};
type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; q: string; total: number; results: Result[] }
  | { kind: "error" };

const RECENT_KEY = "mf_recent_searches";
const QUICK = [
  { label: "New arrivals", href: "/shop?sort=new" },
  { label: "Vinyl", href: "/shop?format=Vinyl" },
  { label: "CD", href: "/shop?format=CD" },
  { label: "Cassette", href: "/shop?format=Cassette" },
];

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.35-4.35" />
  </svg>
);

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((s) => typeof s === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function SearchOverlay() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>([]);
  const router = useRouter();
  const pathname = usePathname();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const close = useCallback(() => setOpen(false), []);

  // ⌘K / Ctrl+K opens from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Navigating away closes the overlay.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Focus, scroll lock and focus return.
  useEffect(() => {
    if (!open) return;
    setRecent(readRecent());
    const trigger = triggerRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      document.body.style.overflow = prevOverflow;
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);

  // Debounced instant search.
  useEffect(() => {
    const term = q.trim();
    setActive(-1);
    if (term.length < 2) {
      setState({ kind: "idle" });
      return;
    }
    setState((s) => (s.kind === "done" ? s : { kind: "loading" }));
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { total: number; results: Result[] };
        setState({ kind: "done", q: term, total: data.total, results: data.results });
      } catch (err) {
        if ((err as Error).name !== "AbortError") setState({ kind: "error" });
      }
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const remember = (term: string) => {
    const next = [term, ...readRecent().filter((r) => r.toLowerCase() !== term.toLowerCase())].slice(0, 5);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
    setRecent(next);
  };

  const goAll = (term: string) => {
    const t = term.trim();
    if (!t) return;
    remember(t);
    router.push(`/shop?q=${encodeURIComponent(t)}`);
    setOpen(false);
  };

  const results = state.kind === "done" ? state.results : [];
  const term = q.trim();

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (q) setQ("");
      else close();
    } else if (e.key === "ArrowDown" && results.length) {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp" && results.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[active];
      if (hit) {
        remember(term);
        router.push(`/releases/${hit.slug}`);
        setOpen(false);
      } else goAll(q);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="nav-btn"
        aria-label="Search"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SearchIcon />
      </button>

      {open && (
        <div
          className="mf-search-ov"
          role="dialog"
          aria-modal="true"
          aria-label="Search the shop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div className="sbox">
            <form
              className="srow"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                goAll(q);
              }}
            >
              <SearchIcon />
              <input
                ref={inputRef}
                className="sinput"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Artist, title or catalogue no."
                aria-label="Search releases"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              />
              {q && (
                <button type="button" className="sclear" aria-label="Clear search" onClick={() => { setQ(""); inputRef.current?.focus(); }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              )}
              <button type="button" className="scancel" onClick={close}>
                Cancel
              </button>
              <kbd className="kbd sesc" aria-hidden="true">Esc</kbd>
              <span className={`sbar${state.kind === "loading" ? " is-on" : ""}`} aria-hidden="true" />
            </form>

            <div className="sbody">
              {state.kind === "idle" && (
                <>
                  {recent.length > 0 && (
                    <section className="ssec">
                      <div className="ssec-h">
                        <span>Recent</span>
                        <button
                          type="button"
                          className="slink"
                          onClick={() => {
                            try {
                              localStorage.removeItem(RECENT_KEY);
                            } catch {}
                            setRecent([]);
                          }}
                        >
                          Clear
                        </button>
                      </div>
                      <ul className="srecent">
                        {recent.map((r) => (
                          <li key={r}>
                            <button type="button" onClick={() => setQ(r)}>
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 7v5l3 2" />
                              </svg>
                              {r}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  <section className="ssec">
                    <div className="ssec-h">
                      <span>Browse</span>
                    </div>
                    <div className="schips">
                      {QUICK.map((c) => (
                        <Link key={c.href} href={c.href} className="schip" onClick={close}>
                          {c.label}
                        </Link>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {state.kind === "loading" && (
                <ul className="sresults" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <li key={i} className="sres is-skel">
                      <span className="sres-cover" />
                      <span className="sres-text">
                        <span className="skel w60" />
                        <span className="skel w40" />
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {state.kind === "error" && (
                <p className="sempty">
                  Search isn’t responding right now. Press <strong>Enter</strong> to search the whole shop.
                </p>
              )}

              {state.kind === "done" && results.length === 0 && (
                <div className="sempty">
                  <p>
                    No releases match <strong>“{state.q}”</strong>.
                  </p>
                  <p className="sempty-sub">Try an artist name, a title, or a catalogue number.</p>
                  <div className="schips">
                    {QUICK.slice(0, 2).map((c) => (
                      <Link key={c.href} href={c.href} className="schip" onClick={close}>
                        {c.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {state.kind === "done" && results.length > 0 && (
                <>
                  <ul className="sresults" id={listId} role="listbox" aria-label="Matching releases">
                    {results.map((r, i) => (
                      <li key={r.slug} role="presentation">
                        <Link
                          id={`${listId}-${i}`}
                          role="option"
                          aria-selected={i === active}
                          href={`/releases/${r.slug}`}
                          className={`sres${i === active ? " is-active" : ""}`}
                          onClick={() => remember(term)}
                          onMouseEnter={() => setActive(i)}
                        >
                          <span className="sres-cover">
                            <CoverImg src={r.cover} alt="" />
                          </span>
                          <span className="sres-text">
                            <span className="sres-title">{r.title}</span>
                            {r.meta && <span className="sres-meta">{r.meta}</span>}
                          </span>
                          {r.price != null && <span className="sres-price">{formatIdr(r.price)}</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="sall" onClick={() => goAll(state.q)}>
                    <span>
                      See all {state.total} {state.total === 1 ? "result" : "results"} for “{state.q}”
                    </span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M5 12h14M12 5l7 7-7 7" />
                    </svg>
                  </button>
                </>
              )}
            </div>
            <div className="sstatus" role="status" aria-live="polite">
              {state.kind === "done" ? `${state.total} ${state.total === 1 ? "release" : "releases"} found` : ""}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
