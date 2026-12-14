import { Link } from 'react-router-dom';

/**
 * Sticky-top announcement bar per mockup-storefront (32px accent bar,
 * inverted-on-accent text, small linked call-out at the end).
 */
export function AnnouncementBar() {
  return (
    <div className="announce" role="region" aria-label="Store announcement">
      <span>Delivery priced at checkout. Pick up in store is free.</span>
      <Link to="/catalog?sort=new">New arrivals just landed</Link>
    </div>
  );
}
