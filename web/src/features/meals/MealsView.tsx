import { Segmented } from '../../components/controls.tsx';
import { go } from '../../nav.ts';
import { useShell } from '../../shell.tsx';
import { CatalogueTab } from './CatalogueTab.tsx';
import { ShoppingTab } from './ShoppingTab.tsx';
import { WeekTab } from './WeekTab.tsx';

type Tab = 'week' | 'catalogue' | 'shopping';
const TABS: Tab[] = ['week', 'catalogue', 'shopping'];

const DEFAULT_TAB: Tab = 'week';

export function MealsView() {
  const { params } = useShell();
  const asked = params.get('tab') as Tab | null;
  const tab = asked && TABS.includes(asked) ? asked : DEFAULT_TAB;

  return (
    <div className="meals">
      <section className="panel meals-panel">
        <header className="panel-header meals-header">
          <h1 className="large-title">Meals</h1>
          <Segmented<Tab>
            className="meals-tabs"
            value={tab}
            onChange={(t) => go(`meals?tab=${t}`)}
            options={[
              { value: 'week', label: 'Dinners' },
              { value: 'catalogue', label: 'Catalogue' },
              { value: 'shopping', label: 'Shopping List' },
            ]}
          />
        </header>
        {tab === 'week' && <WeekTab />}
        {tab === 'catalogue' && <CatalogueTab />}
        {tab === 'shopping' && <ShoppingTab />}
      </section>
    </div>
  );
}
