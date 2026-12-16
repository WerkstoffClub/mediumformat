import { useSearchParams } from 'react-router-dom';
import { PageHeader, Tabs, type TabDef } from '../../components/ui/Page';
import { PurchaseOrdersList } from './PurchaseOrdersList';
import { ImportsList } from '../imports/ImportsList';
import { ConsolidationsList } from '../consolidations/ConsolidationsList';
import { TrendsTab } from './TrendsTab';

type PoTab = 'orders' | 'trends' | 'imports' | 'consolidations';

const TABS: TabDef[] = [
  { key: 'orders', label: 'Purchase orders' },
  { key: 'trends', label: 'Trends' },
  { key: 'imports', label: 'Imports' },
  { key: 'consolidations', label: 'Consolidations' },
];

const SUBS: Record<Exclude<PoTab, 'orders'>, string> = {
  trends: 'What is trending in Indonesia (Spotify chart + Google Trends) against our stock, with an AI buying assistant.',
  imports: 'Vendor invoices — from parsed PDF to landed inventory.',
  consolidations: 'Group international orders by freight forwarder, then split the forwarder invoice across lines by weight.',
};

const isPoTab = (v: string | null): v is Exclude<PoTab, 'orders'> =>
  v === 'trends' || v === 'imports' || v === 'consolidations';

/** Purchase Orders home. Purchase orders (buying stock), Trends (what to buy), Imports (vendor
 *  invoices) and Forwarder Consolidations live as tabs of one page —
 *  formerly three separate sidebar items. */
export function PurchaseOrdersHub() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: PoTab = isPoTab(raw) ? raw : 'orders';

  // Preserve any other search params (e.g. ?q=) when switching tabs.
  const setTab = (key: string) => {
    const next = new URLSearchParams(params);
    if (key === 'orders') next.delete('tab'); else next.set('tab', key);
    setParams(next, { replace: true });
  };

  const tabBar = <Tabs tabs={TABS} active={tab} onChange={setTab} />;

  // The orders tab owns its header (Export / Sync / Create PO need its state).
  if (tab === 'orders') return <PurchaseOrdersList tabs={tabBar} />;

  return (
    <div>
      <PageHeader title="Purchase Orders" sub={SUBS[tab]} />
      {tabBar}
      {tab === 'trends' ? <TrendsTab /> : tab === 'imports' ? <ImportsList /> : <ConsolidationsList />}
    </div>
  );
}
