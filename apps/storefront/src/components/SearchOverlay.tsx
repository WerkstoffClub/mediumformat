import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { listReleases, type Release } from '../api/storefront';
import { useCurrency } from '../hooks/useCurrency';

/**
 * Storefront search sheet. Full-screen on phones (with a Cancel button
 * in thumb reach), a centred panel on desktop. Instant results come from
 * /storefront/releases?q=, which matches artist, title, label and
 * catalogue number. Recent searches live in localStorage only.
 */

const RECENT_KEY = 'mf_recent_searches';
const BROWSE: { label: string; to: string }[] = [
  { label: 'New arrivals', to: '/catalog' },
  { label: 'Vinyl LP', to: '/catalog?format=LP' },
  { label: 'Pre-orders', to: '/preorders' },
  { label: 'News', to: '/news' },
];

const FORMAT_LABEL: Record<string, string> = {
  LP: 'LP', TWO_LP: '2×LP', THREE_LP: '3×LP', TWELVE_INCH: '12"', SEVEN_INCH: '7"',
  CD: 'CD', TWO_CD: '2×CD', CASSETTE: 'Cassette', MERCH: 'Merch',
};

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}
function pushRecent(q: string) {
  try {
    const next = [q, ...readRecent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: ignore */
  }
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; items: Release[] }
  | { kind: 'error' };

export function SearchOverlay({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { formatPrice } = useCurrency();
  const [q, setQ] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>(() => readRecent());
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const term = q.trim();

  // Lock page scroll; restore focus to the opener on close.
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  // Debounced instant search.
  useEffect(() => {
    if (term.length < 2) {
      setState({ kind: 'idle' });
      return;
    }
    setState({ kind: 'loading' });
    let cancelled = false;
    const t = window.setTimeout(() => {
      listReleases({ q: term, limit: 8 })
        .then((items) => !cancelled && setState({ kind: 'done', items }))
        .catch(() => !cancelled && setState({ kind: 'error' }));
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [term]);

  useEffect(() => setActive(-1), [state]);

  const items = state.kind === 'done' ? state.items.filter((r) => r.slug) : [];

  function goAll(value = term) {
    const v = value.trim();
    if (v) pushRecent(v);
    onClose();
    navigate(v ? `/catalog?q=${encodeURIComponent(v)}` : '/catalog');
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = items[active];
      if (pick?.slug) {
        if (term) pushRecent(term);
        onClose();
        navigate(`/releases/${encodeURIComponent(pick.slug)}`);
      } else {
        goAll();
      }
    }
  }

  return (
    <div
      className="mf-search-ov"
      role="dialog"
      aria-modal="true"
      aria-label="Search the shop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mf-sbox">
        <form
          className="mf-srow"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            goAll();
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="mf-sinput"
            placeholder="Artist, title, label, cat no."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          />
          {q && (
            <button type="button" className="mf-sclear" aria-label="Clear search" onClick={() => { setQ(''); inputRef.current?.focus(); }}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12" />
                <path d="M18 6l-12 12" />
              </svg>
            </button>
          )}
          <button type="button" className="mf-scancel" onClick={onClose}>
            Cancel
          </button>
        </form>

        <div className="mf-sbody" aria-live="polite">
          {state.kind === 'idle' && (
            <>
              {recent.length > 0 && (
                <section className="mf-ssec">
                  <div className="mf-shead">
                    <span>Recent</span>
                    <button
                      type="button"
                      className="mf-slink"
                      onClick={() => {
                        localStorage.removeItem(RECENT_KEY);
                        setRecent([]);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  <ul className="mf-srecent">
                    {recent.map((r) => (
                      <li key={r}>
                        <button type="button" onClick={() => setQ(r)}>
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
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
              <section className="mf-ssec">
                <div className="mf-shead"><span>Browse</span></div>
                <div className="mf-schips">
                  {BROWSE.map((b) => (
                    <Link key={b.to} to={b.to} className="mf-schip" onClick={onClose}>
                      {b.label}
                    </Link>
                  ))}
                </div>
              </section>
            </>
          )}

          {state.kind === 'loading' && (
            <ul className="mf-sresults" aria-hidden>
              {[0, 1, 2].map((i) => (
                <li key={i} className="mf-sres is-skel">
                  <span className="mf-sthumb" />
                  <span className="mf-sskel" />
                </li>
              ))}
            </ul>
          )}

          {state.kind === 'error' && (
            <p className="mf-smsg">
              Search is unavailable right now.{' '}
              <button type="button" className="mf-slink" onClick={() => goAll()}>
                Open the catalogue
              </button>
            </p>
          )}

          {state.kind === 'done' && items.length === 0 && (
            <p className="mf-smsg">
              Nothing matches &ldquo;{term}&rdquo;. Try an artist name, a label or a catalogue number.
            </p>
          )}

          {items.length > 0 && (
            <>
              <ul className="mf-sresults" id={listId} role="listbox" aria-label="Matching records">
                {items.map((r, i) => (
                  <li key={r.id} role="option" id={`${listId}-${i}`} aria-selected={i === active}>
                    <Link
                      to={`/releases/${encodeURIComponent(r.slug!)}`}
                      className={`mf-sres${i === active ? ' is-active' : ''}`}
                      onClick={() => {
                        pushRecent(term);
                        onClose();
                      }}
                      onMouseEnter={() => setActive(i)}
                    >
                      <span className="mf-sthumb">
                        {r.imageUrl && <img src={r.imageUrl} alt="" loading="lazy" />}
                      </span>
                      <span className="mf-smeta">
                        <span className="mf-sartist">{r.artist}</span>
                        <span className="mf-stitle">{r.title}</span>
                        <span className="mf-ssub">
                          {[FORMAT_LABEL[r.format] ?? r.format, r.label, r.catNumber].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="mf-sprice">{formatPrice(r.priceIdr)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <button type="button" className="mf-sall" onClick={() => goAll()}>
                See all results for &ldquo;{term}&rdquo;
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
