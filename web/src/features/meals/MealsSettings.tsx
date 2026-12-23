import { DealsSettings } from './DealsSettings.tsx';
import { PantrySettings } from './PantrySettings.tsx';

/** The Meals groups in Settings. */
export function MealsSettings() {
  return (
    <>
      <PantrySettings />
      <DealsSettings />
    </>
  );
}
