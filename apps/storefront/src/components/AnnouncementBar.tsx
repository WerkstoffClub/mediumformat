import { Link } from 'react-router-dom';

/**
 * Sticky-top announcement bar per mockup-storefront (32px accent bar,
 * inverted-on-accent text, small linked call-out at the end).
 */
export function AnnouncementBar() {
  return (
    <div className="announce" role="region" aria-label="Store announcement">
      <span>
        Rp&nbsp;25.000 off orders over Rp&nbsp;500.000 with code <strong>MEDIUM25</strong>
      </span>
      <Link to="/catalog?sort=new">New arrivals just landed</Link>
    </div>
  );
}
