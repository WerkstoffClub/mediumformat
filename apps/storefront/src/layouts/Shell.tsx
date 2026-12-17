import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AnnouncementBar } from '../components/AnnouncementBar';
import { Nav } from '../components/Nav';
import { Footer } from '../components/Footer';
import { NowPlayingBar } from '../components/NowPlayingBar';
import { AdminBar } from '../admin/AdminBar';
import { SaveBar } from '../admin/SaveBar';
import { AdminLoginPopover } from '../admin/AdminLoginPopover';
import { trackPageView } from '../lib/track';

/**
 * The chrome shared by every page: announcement bar, sticky nav, footer,
 * and the sticky Now-Playing bar at the bottom.
 */
export function Shell() {
  const { pathname } = useLocation();
  const firstRun = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    // Keep the server-rendered per-release <title> on first load; reset it on client-side navigation.
    if (!firstRun.current) document.title = 'Medium Format® — Storefront';
    firstRun.current = false;
    trackPageView(pathname);
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--canvas)' }}>
      <AnnouncementBar />
      <Nav />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
      <NowPlayingBar />
      <AdminBar />
      <SaveBar />
      <AdminLoginPopover />
    </div>
  );
}
