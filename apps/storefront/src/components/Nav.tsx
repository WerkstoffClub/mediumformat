import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useCurrency } from '../hooks/useCurrency';
import { useCart } from '../hooks/useCart';
import { SearchOverlay } from './SearchOverlay';

type MenuKey = 'shop' | 'formats' | 'style' | 'news' | null;

interface MegaLink {
  label: string;
  to: string;
}

interface MegaConfig {
  key: Exclude<MenuKey, null>;
  triggerLabel: string;
  triggerTo: string;
  links: MegaLink[];
  gridLinks?: boolean;
  hero: {
    eyebrow: string;
    title: string;
    ctaLabel: string;
    ctaTo: string;
  };
}

const SHOP_MENU: MegaConfig = {
  key: 'shop',
  triggerLabel: 'Shop',
  triggerTo: '/catalog',
  links: [
    { label: 'New Releases', to: '/catalog?sort=new' },
    { label: 'Best Selling', to: '/catalog?sort=best' },
    { label: 'Pre-Orders', to: '/preorders' },
    { label: 'On-Sale', to: '/catalog?sale=1' },
  ],
  hero: {
    eyebrow: 'New this week',
    title: 'Fresh arrivals just landed',
    ctaLabel: 'Shop new arrivals',
    ctaTo: '/catalog?sort=new',
  },
};

const FORMATS_MENU: MegaConfig = {
  key: 'formats',
  triggerLabel: 'Formats',
  triggerTo: '/catalog',
  gridLinks: true,
  links: [
    { label: 'Vinyls', to: '/catalog?format=LP' },
    { label: 'Cassettes', to: '/catalog?format=CASSETTE' },
    { label: 'CD', to: '/catalog?format=CD' },
    { label: '7" Singles', to: '/catalog?format=SEVEN_INCH' },
    { label: '12" Singles', to: '/catalog?format=TWELVE_INCH' },
    { label: 'Merchandise', to: '/catalog?format=MERCH' },
  ],
  hero: {
    eyebrow: 'All formats',
    title: 'Vinyl, CD, cassette & more',
    ctaLabel: 'Browse all formats',
    ctaTo: '/catalog',
  },
};

const STYLE_MENU: MegaConfig = {
  key: 'style',
  triggerLabel: 'Style',
  triggerTo: '/catalog',
  gridLinks: true,
  links: [
    { label: 'Electronic', to: '/catalog?genre=electronic' },
    { label: 'Jazz', to: '/catalog?genre=jazz' },
    { label: 'Soul', to: '/catalog?genre=soul' },
    { label: 'Hip-Hop', to: '/catalog?genre=hiphop' },
    { label: 'Rock', to: '/catalog?genre=rock' },
    { label: 'Ambient', to: '/catalog?genre=ambient' },
    { label: 'Funk', to: '/catalog?genre=funk' },
    { label: 'World', to: '/catalog?genre=world' },
    { label: 'Indie', to: '/catalog?genre=indie' },
  ],
  hero: {
    eyebrow: 'Curated by genre',
    title: 'From jazz to ambient',
    ctaLabel: 'Explore genres',
    ctaTo: '/catalog',
  },
};

const NEWS_MENU: MegaConfig = {
  key: 'news',
  triggerLabel: 'News',
  triggerTo: '/news',
  links: [
    { label: 'Review', to: '/news?category=review' },
    { label: 'Staff Picks', to: '/news?category=staff%20picks' },
    { label: 'New Arrivals', to: '/news?category=new%20arrivals' },
    { label: 'Feature', to: '/news?category=feature' },
    { label: 'Selector', to: '/news?category=selector' },
  ],
  hero: {
    eyebrow: 'Latest story',
    title: 'Reviews and staff picks from Jakarta',
    ctaLabel: 'Read the news',
    ctaTo: '/news',
  },
};

const MENUS: MegaConfig[] = [SHOP_MENU, FORMATS_MENU, STYLE_MENU, NEWS_MENU];

export function Nav() {
  const { theme, toggle } = useTheme();
  const { currency, setCurrency } = useCurrency();
  const { count: cartCount } = useCart();
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const closeTimer = useRef<number | null>(null);

  // Close menus + search on route change.
  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
    setSearchOpen(false);
  }, [location.pathname, location.search]);

  // Global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const scheduleClose = useCallback(() => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenMenu(null), 120);
  }, []);
  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const openViaEnter = (key: Exclude<MenuKey, null>) => () => {
    cancelClose();
    setOpenMenu(key);
  };


  return (
    <>
      <nav className="mf-nav" aria-label="Primary">
        {/* Left: hamburger (mobile) + logo */}
        <div className="mf-nav-left">
          <button
            type="button"
            className="mf-hamburger"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              {mobileOpen ? (
                <>
                  <path d="M6 6l12 12" />
                  <path d="M18 6l-12 12" />
                </>
              ) : (
                <>
                  <path d="M4 7h16" />
                  <path d="M4 12h16" />
                  <path d="M4 17h16" />
                </>
              )}
            </svg>
          </button>
          <Link to="/" className="mf-nav-logo" aria-label="Medium Format — Home">
            <img src="/MF_Lockup_White.svg" alt="Medium Format" className="mf-logo mf-logo-dark" />
            <img src="/MF_Lockup_Black.svg" alt="Medium Format" className="mf-logo mf-logo-light" />
          </Link>
        </div>

        {/* Center: mega menu */}
        <div className="mf-nav-menu">
          {MENUS.map((cfg) => (
            <MegaMenuItem
              key={cfg.key}
              cfg={cfg}
              openMenu={openMenu}
              onEnter={openViaEnter(cfg.key)}
              onLeave={scheduleClose}
            />
          ))}
          <NavLink to="/pages/about" className={({ isActive }) => `mf-nav-link${isActive ? ' on' : ''}`}>
            About
          </NavLink>
        </div>

        {/* Right: actions */}
        <div className="mf-nav-actions">
          <button
            type="button"
            className="mf-icon-btn"
            aria-label="Search (Cmd/Ctrl-K)"
            onClick={() => setSearchOpen(true)}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
          </button>
          <button
            type="button"
            className="mf-icon-btn"
            aria-label="Wishlist"
            title="Wishlist"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="mf-icon-btn"
          >
            {theme === 'dark' ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
              </svg>
            )}
          </button>
          <div className="mf-cart-wrap">
            <Link
              to="/cart"
              className="mf-icon-btn"
              aria-label={cartCount ? `Cart, ${cartCount} item${cartCount === 1 ? '' : 's'}` : 'Cart, empty'}
              title="Cart"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <path d="M3 6h18" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </Link>
            {cartCount > 0 && <span className="mf-cart-badge mono" aria-hidden>{cartCount}</span>}
          </div>
          <div className="mf-cur-switch" role="group" aria-label="Currency">
            <button
              type="button"
              className={currency === 'IDR' ? 'mf-cur-btn on' : 'mf-cur-btn'}
              aria-pressed={currency === 'IDR'}
              onClick={() => setCurrency('IDR')}
            >
              IDR
            </button>
            <button
              type="button"
              className={currency === 'USD' ? 'mf-cur-btn on' : 'mf-cur-btn'}
              aria-pressed={currency === 'USD'}
              onClick={() => setCurrency('USD')}
            >
              USD
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="mf-mobile-drawer" role="dialog" aria-label="Mobile menu">
          {MENUS.map((menu) => (
            <MobileGroup key={menu.key} label={menu.triggerLabel}>
              {menu.links.map((l) => (
                <Link key={l.to + l.label} to={l.to} className="mf-mobile-link">
                  {l.label}
                </Link>
              ))}
            </MobileGroup>
          ))}
          <div className="mf-mobile-sep" aria-hidden />
          <Link to="/pages/about" className="mf-mobile-link mf-mobile-top">About</Link>
        </div>
      )}

      {searchOpen && <SearchOverlay onClose={() => setSearchOpen(false)} />}

      <style>{`
        .mf-nav {
          position: sticky;
          top: 0;
          z-index: 100;
          height: var(--nav-h);
          background: var(--surface);
          border-bottom: 1px solid var(--hairline);
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          align-items: center;
          padding: 0 24px;
        }
        .mf-nav-left {
          display: flex;
          align-items: center;
          gap: 8px;
          justify-self: start;
        }
        .mf-nav-logo {
          display: inline-flex;
          align-items: center;
          gap: 1px;
          color: var(--ink);
          text-decoration: none;
        }
        .mf-nav-logo .mf-logo { height: 20px; }
        .mf-nav-menu {
          display: flex;
          align-items: center;
          gap: 4px;
          justify-self: center;
        }
        .mf-nav-actions {
          display: flex;
          align-items: center;
          gap: 2px;
          justify-self: end;
        }
        .mf-hamburger {
          display: none;
          width: 38px; height: 38px;
          align-items: center; justify-content: center;
          border: none; background: transparent;
          color: var(--body); cursor: pointer;
          border-radius: var(--r-md);
          transition: background .15s, color .15s;
        }
        .mf-hamburger:hover { background: var(--raised); color: var(--ink); }

        .mf-menu-item { position: relative; }
        .mf-menu-item::after {
          content: "";
          position: absolute;
          left: 0; right: 0;
          top: 100%;
          height: 14px;
        }
        .mf-nav-link {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font: 500 13px/1 var(--ui);
          color: var(--body);
          text-decoration: none;
          padding: 7px 11px;
          border-radius: var(--r-md);
          background: transparent;
          border: none;
          cursor: pointer;
          transition: color .15s, background .15s;
        }
        .mf-nav-link:hover, .mf-nav-link.on {
          color: var(--ink);
          background: var(--raised);
        }
        .mf-nav-link .mf-chev {
          font-size: 9px;
          opacity: 0.7;
        }

        /* Mega panel */
        .mf-mega {
          position: absolute;
          top: calc(100% + 10px);
          left: 50%;
          transform: translateX(-50%) translateY(4px);
          display: flex;
          width: 560px;
          background: var(--surface);
          border: 1px solid var(--hairline);
          border-radius: var(--r-lg);
          box-shadow: var(--e2);
          overflow: hidden;
          opacity: 0;
          visibility: hidden;
          transition: opacity .15s, transform .15s;
          z-index: 120;
        }
        .mf-mega.open {
          opacity: 1;
          visibility: visible;
          transform: translateX(-50%) translateY(0);
        }
        .mf-mega-links {
          flex: 1;
          padding: 10px;
          min-width: 0;
        }
        .mf-mega-links.grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
        }
        .mf-mega-link {
          display: block;
          padding: 6px 12px;
          border-radius: var(--r-pill);
          font-size: 13px;
          line-height: 1.3;
          color: var(--body);
          text-decoration: none;
          transition: background .12s, color .12s;
        }
        .mf-mega-link:hover {
          background: var(--accent);
          color: var(--accent-text);
        }
        .mf-mega-hero {
          width: 220px;
          flex-shrink: 0;
          background: var(--raised);
          border-left: 1px solid var(--hairline);
          padding: 16px;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          gap: 6px;
          text-decoration: none;
          position: relative;
          overflow: hidden;
          transition: background .15s;
        }
        .mf-mega-hero:hover { background: var(--canvas); }
        .mf-mega-hero .mh-art {
          position: absolute;
          top: 14px; right: 14px;
          width: 56px; height: 56px;
          border-radius: 50%;
          background: repeating-radial-gradient(circle at 50% 50%, var(--hairline) 0 3px, transparent 3px 6px);
          opacity: 0.6;
        }
        html[data-theme="light"] .mf-mega-hero .mh-art {
          background: repeating-radial-gradient(circle at 50% 50%, #00000022 0 3px, transparent 3px 6px);
        }
        .mf-mega-hero .mh-eyebrow {
          font-family: var(--ui);
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--mute);
        }
        .mf-mega-hero .mh-title {
          font-size: 15px;
          font-weight: 600;
          letter-spacing: -0.02em;
          color: var(--ink);
          line-height: 1.3;
        }
        .mf-mega-hero .mh-cta {
          font-size: 12px;
          font-weight: 500;
          color: var(--ink);
          display: flex;
          align-items: center;
          gap: 4px;
          margin-top: 4px;
        }
        .mf-mega-hero .mh-cta svg {
          width: 12px; height: 12px;
          transition: transform .15s;
        }
        .mf-mega-hero:hover .mh-cta svg { transform: translateX(3px); }

        /* Icon buttons */
        .mf-icon-btn {
          width: 38px; height: 38px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: none;
          background: transparent;
          color: var(--body);
          border-radius: var(--r-md);
          cursor: pointer;
          position: relative;
          transition: background .15s, color .15s;
        }
        .mf-icon-btn:hover { background: var(--raised); color: var(--ink); }
        .mf-icon-btn:disabled { cursor: not-allowed; }
        .mf-cart-wrap { position: relative; }
        .mf-cart-badge {
          pointer-events: none;
          position: absolute;
          top: 4px; right: 4px;
          min-width: 18px; height: 18px;
          padding: 0 4px;
          border-radius: var(--r-pill);
          background: var(--accent);
          color: var(--accent-text);
          font-size: 11px;
          font-weight: 600;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        /* Currency switcher */
        .mf-cur-switch {
          display: flex;
          border: 1px solid var(--hairline);
          border-radius: var(--r-pill);
          padding: 2px;
          margin-left: 4px;
        }
        .mf-cur-btn {
          font-family: var(--ui);
          font-size: 11px;
          font-weight: 500;
          color: var(--mute);
          background: transparent;
          border: none;
          border-radius: var(--r-pill);
          padding: 5px 10px;
          cursor: pointer;
          transition: background .15s, color .15s;
        }
        .mf-cur-btn.on {
          background: var(--accent);
          color: var(--accent-text);
        }

        /* Mobile drawer */
        .mf-mobile-drawer {
          position: sticky;
          top: var(--nav-h);
          z-index: 90;
          background: var(--surface);
          border-bottom: 1px solid var(--hairline);
          padding: 12px 16px 18px;
          display: flex;
          flex-direction: column;
          gap: 2px;
          /* Scroll inside the drawer: it is taller than a phone screen, and
             as a sticky element its bottom links were otherwise unreachable. */
          max-height: calc(100dvh - var(--nav-h));
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          padding-bottom: calc(18px + env(safe-area-inset-bottom));
        }
        .mf-mobile-group-label {
          font-size: 11px;
          font-weight: 500;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--mute);
          padding: 12px 10px 6px;
        }
        .mf-mobile-link {
          display: block;
          padding: 10px 12px;
          border-radius: var(--r-md);
          font-size: 14px;
          color: var(--body);
          text-decoration: none;
          transition: background .15s, color .15s;
        }
        .mf-mobile-sep { height: 1px; background: var(--hairline); margin: 10px 10px 4px; }
        .mf-mobile-top { font-weight: 500; color: var(--ink); }
        .mf-mobile-link:hover, .mf-mobile-link:focus-visible {
          background: var(--raised);
          color: var(--ink);
        }

        /* Search sheet — full screen on phones, centred panel on desktop */
        .mf-search-ov {
          position: fixed;
          inset: 0;
          z-index: 300;
          background: rgba(0,0,0,.7);
          backdrop-filter: blur(8px);
          display: flex;
          align-items: flex-start;
          justify-content: center;
          padding: 88px 16px 16px;
          animation: mf-fade .16s ease-out;
        }
        html[data-theme="light"] .mf-search-ov { background: rgba(255,255,255,.6); }
        .mf-sbox {
          width: 100%;
          max-width: 600px;
          max-height: calc(100dvh - 120px);
          display: flex;
          flex-direction: column;
          background: var(--surface);
          border: 1px solid var(--hairline);
          border-radius: var(--r-xl);
          overflow: hidden;
          box-shadow: var(--e3);
        }
        .mf-srow {
          display: flex;
          align-items: center;
          padding: 6px 8px 6px 16px;
          gap: 10px;
          min-height: 56px;
          border-bottom: 1px solid var(--hairline);
          flex-shrink: 0;
        }
        .mf-srow > svg { color: var(--mute); flex-shrink: 0; }
        .mf-sinput {
          flex: 1;
          min-width: 0;
          height: 44px;
          background: transparent;
          border: none;
          outline: none;
          font-size: 16px; /* 16px stops iOS zooming on focus */
          font-family: var(--ui);
          color: var(--ink);
        }
        .mf-sinput::-webkit-search-cancel-button { display: none; }
        /* The row itself carries focus; no second box around the field. */
        .mf-sbox .mf-sinput, .mf-sbox .mf-sinput:focus, .mf-sbox .mf-sinput:focus-visible {
          border: 0; outline: none; box-shadow: none; padding: 0; border-radius: 0;
        }
        .mf-srow:focus-within { box-shadow: inset 0 -2px 0 var(--ink); }
        .mf-sinput::placeholder { color: var(--mute); }
        .mf-sclear, .mf-scancel {
          background: none; border: 0; cursor: pointer; color: var(--mute);
          min-height: 44px; font-family: var(--ui);
        }
        .mf-sclear { width: 36px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; }
        .mf-sclear:hover, .mf-scancel:hover { color: var(--ink); }
        .mf-scancel { font-size: 14px; padding: 0 10px; }
        .mf-sclear:focus-visible, .mf-scancel:focus-visible, .mf-slink:focus-visible,
        .mf-schip:focus-visible, .mf-sres:focus-visible, .mf-sall:focus-visible,
        .mf-srecent button:focus-visible {
          outline: 2px solid var(--ink); outline-offset: -2px;
        }
        .mf-sbody { overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
        .mf-ssec { padding: 14px 16px 4px; }
        .mf-shead {
          display: flex; justify-content: space-between; align-items: center;
          font-size: 11px; letter-spacing: .08em; text-transform: uppercase;
          color: var(--mute); margin-bottom: 6px;
        }
        .mf-slink {
          background: none; border: 0; padding: 0; cursor: pointer;
          color: var(--ink); font: inherit; text-decoration: underline; text-underline-offset: 3px;
        }
        .mf-shead .mf-slink { color: var(--mute); text-transform: none; letter-spacing: 0; font-size: 12px; min-height: 32px; }
        .mf-srecent { list-style: none; margin: 0; padding: 0; }
        .mf-srecent button {
          display: flex; align-items: center; gap: 10px; width: 100%;
          min-height: 44px; padding: 0 4px; background: none; border: 0; cursor: pointer;
          color: var(--ink); font: 15px var(--ui); text-align: left; border-radius: var(--r-sm);
        }
        .mf-srecent button svg { color: var(--mute); flex-shrink: 0; }
        .mf-srecent button:hover { background: var(--raised); }
        .mf-schips { display: flex; flex-wrap: wrap; gap: 8px; padding-bottom: 12px; }
        .mf-schip {
          display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px;
          border: 1px solid var(--hairline); border-radius: 999px;
          color: var(--ink); font-size: 13px; text-decoration: none;
        }
        .mf-schip:hover { background: var(--raised); }
        .mf-sresults { list-style: none; margin: 0; padding: 6px; }
        .mf-sres {
          display: grid; grid-template-columns: 48px 1fr auto; gap: 12px; align-items: center;
          padding: 8px; border-radius: var(--r-sm); color: var(--ink); text-decoration: none;
          min-height: 64px;
        }
        .mf-sres.is-active { background: var(--raised); }
        .mf-sthumb {
          width: 48px; height: 48px; border-radius: 4px; overflow: hidden;
          background: var(--raised); display: block;
        }
        .mf-sthumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .mf-smeta { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; }
        .mf-sartist, .mf-stitle, .mf-ssub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .mf-sartist { font-size: 14px; font-weight: 600; }
        .mf-stitle { font-size: 14px; color: var(--body, var(--ink)); }
        .mf-ssub { font-size: 12px; color: var(--mute); }
        .mf-sprice { font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .is-skel .mf-sskel {
          height: 12px; border-radius: 6px; background: var(--raised); width: 60%;
          animation: mf-pulse 1.2s ease-in-out infinite;
        }
        .mf-smsg { padding: 20px 16px; margin: 0; font-size: 14px; color: var(--mute); line-height: 1.5; }
        .mf-sall {
          display: block; width: 100%; min-height: 52px; background: none; cursor: pointer;
          border: 0; border-top: 1px solid var(--hairline);
          color: var(--ink); font: 600 14px var(--ui); text-align: center;
        }
        .mf-sall:hover { background: var(--raised); }
        @keyframes mf-fade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes mf-pulse { 50% { opacity: .45 } }
        @media (prefers-reduced-motion: reduce) {
          .mf-search-ov, .is-skel .mf-sskel { animation: none; }
        }
        @media (max-width: 640px) {
          .mf-search-ov { padding: 0; background: var(--surface); backdrop-filter: none; }
          html[data-theme="light"] .mf-search-ov { background: var(--surface); }
          .mf-sbox {
            max-width: none; max-height: none; height: 100dvh;
            border: 0; border-radius: 0; box-shadow: none;
            padding-top: env(safe-area-inset-top);
          }
          .mf-sbody { flex: 1; padding-bottom: env(safe-area-inset-bottom); }
        }

        /* Responsive */
        @media (max-width: 900px) {
          .mf-nav-menu { display: none; }
          .mf-hamburger { display: inline-flex; }
          .mf-nav { grid-template-columns: auto 1fr auto; padding: 0 12px; }
          .mf-nav-actions { justify-self: end; }
          .mf-cur-switch { display: none; }
        }
      `}</style>
    </>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────

function MegaMenuItem({
  cfg,
  openMenu,
  onEnter,
  onLeave,
}: {
  cfg: MegaConfig;
  openMenu: MenuKey;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const open = openMenu === cfg.key;
  return (
    <div
      className="mf-menu-item"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onFocus={onEnter}
      onBlur={onLeave}
    >
      <Link
        to={cfg.triggerTo}
        className="mf-nav-link"
        aria-haspopup="true"
        aria-expanded={open}
      >
        {cfg.triggerLabel}
        <span className="mf-chev" aria-hidden>▾</span>
      </Link>
      <div
        className={open ? 'mf-mega open' : 'mf-mega'}
        role="menu"
        aria-label={`${cfg.triggerLabel} submenu`}
      >
        <div className={cfg.gridLinks ? 'mf-mega-links grid' : 'mf-mega-links'}>
          {cfg.links.map((l) => (
            <Link
              key={l.to + l.label}
              to={l.to}
              className="mf-mega-link"
              role="menuitem"
            >
              {l.label}
            </Link>
          ))}
        </div>
        <Link to={cfg.hero.ctaTo} className="mf-mega-hero" role="menuitem">
          <span className="mh-art" aria-hidden />
          <span className="mh-eyebrow">{cfg.hero.eyebrow}</span>
          <span className="mh-title">{cfg.hero.title}</span>
          <span className="mh-cta">
            {cfg.hero.ctaLabel}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </span>
        </Link>
      </div>
    </div>
  );
}

function MobileGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mf-mobile-group-label">{label}</div>
      {children}
    </div>
  );
}
