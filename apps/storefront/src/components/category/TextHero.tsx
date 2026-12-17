import { Link } from 'react-router-dom';
import type { CategoryPage } from '../../api/storefront';
import { Editable } from '../../admin/Editable';

/**
 * TEXT_HERO and NO_HERO templates — type-led openers for editorial pages.
 * TEXT_HERO: kicker, large headline, intro copy and CTA on the page
 * background. NO_HERO: just the page title, so the body starts high on
 * a phone screen (policies, FAQ).
 */
export function TextHero({ page, minimal = false }: { page: CategoryPage; minimal?: boolean }) {
  const { kicker, headline, title, salesCopy, ctaLabel, ctaHref } = page;
  return (
    <header className={`mf-text-hero${minimal ? ' is-minimal' : ''}`} data-template={minimal ? 'NO_HERO' : 'TEXT_HERO'}>
      <div className="mf-text-hero-inner">
        {!minimal && (
          <Editable entity="categoryPage" id={page.id} field="kicker" value={kicker}
            as="span" className="mf-text-hero-kicker" placeholder="Kicker" />
        )}
        {minimal ? (
          <h1 className="mf-text-hero-h1">{title}</h1>
        ) : (
          <Editable entity="categoryPage" id={page.id} field="headline" value={headline} fallback={title}
            as="h1" className="mf-text-hero-h1" placeholder="Headline" />
        )}
        {!minimal && (
          <Editable entity="categoryPage" id={page.id} field="salesCopy" value={salesCopy} multiline
            as="p" className="mf-text-hero-lede" placeholder="Intro" />
        )}
        {!minimal && ctaLabel && ctaHref && (
          <Link to={ctaHref} className="mf-text-hero-cta">
            {ctaLabel}
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </Link>
        )}
      </div>
      <style>{`
        .mf-text-hero { border-bottom: 1px solid var(--hairline); }
        .mf-text-hero-inner {
          max-width: 760px; margin: 0 auto;
          padding: clamp(40px, 9vw, 96px) 20px clamp(32px, 6vw, 64px);
          display: flex; flex-direction: column; align-items: flex-start; gap: 16px;
        }
        .mf-text-hero.is-minimal .mf-text-hero-inner { padding-top: clamp(28px, 6vw, 56px); padding-bottom: 24px; }
        .mf-text-hero-kicker {
          font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--mute);
        }
        .mf-text-hero-h1 {
          margin: 0; color: var(--ink); font-weight: 600;
          font-size: clamp(32px, 7vw, 60px); line-height: 1.04; letter-spacing: -0.04em;
          text-wrap: balance;
        }
        .mf-text-hero.is-minimal .mf-text-hero-h1 { font-size: clamp(28px, 5.5vw, 44px); }
        .mf-text-hero-lede {
          margin: 0; color: var(--body); font-size: 17px; line-height: 1.6; max-width: 60ch;
          text-wrap: pretty;
        }
        .mf-text-hero-cta {
          display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 18px;
          border-radius: 999px; background: var(--ink); color: var(--canvas, var(--surface));
          font-size: 14px; font-weight: 600; text-decoration: none; margin-top: 4px;
        }
        .mf-text-hero-cta:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; }
      `}</style>
    </header>
  );
}

/** Markdown body for CONTENT_PAGE. Source is HTML-escaped by renderMarkdown. */
export function PageBody({ html }: { html: string }) {
  return (
    <article className="mf-page-body">
      <div className="mf-page-prose" dangerouslySetInnerHTML={{ __html: html }} />
      <style>{`
        .mf-page-body { max-width: 760px; margin: 0 auto; padding: 32px 20px 72px; }
        .mf-page-prose { color: var(--body); font-size: 17px; line-height: 1.75; max-width: 68ch; }
        .mf-page-prose > :first-child { margin-top: 0; }
        .mf-page-prose p { margin: 0 0 20px; }
        .mf-page-prose strong { color: var(--ink); font-weight: 600; }
        .mf-page-prose h1, .mf-page-prose h2, .mf-page-prose h3 {
          color: var(--ink); font-weight: 600; letter-spacing: -0.03em; line-height: 1.2;
          margin: 36px 0 14px;
        }
        .mf-page-prose h1 { font-size: 28px; }
        .mf-page-prose h2 { font-size: 23px; }
        .mf-page-prose h3 { font-size: 19px; }
        .mf-page-prose a { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--hairline); }
        .mf-page-prose a:hover { text-decoration-color: var(--ink); }
        .mf-page-prose ul, .mf-page-prose ol { padding-left: 1.3em; margin: 0 0 20px; }
        .mf-page-prose ul { list-style: disc; }
        .mf-page-prose ol { list-style: decimal; }
        .mf-page-prose li { margin-bottom: .4em; }
        .mf-page-prose blockquote { margin: 28px 0; padding: 4px 0 4px 20px; border-left: 3px solid var(--hairline); color: var(--ink); }
        .mf-page-prose hr { border: 0; border-top: 1px solid var(--hairline); margin: 36px 0; }
        @media (max-width: 640px) { .mf-page-prose { font-size: 16px; } }
      `}</style>
    </article>
  );
}
