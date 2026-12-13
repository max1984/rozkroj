import { MaterialManager } from '../settings/MaterialManager';
import { KerfSettings } from '../settings/KerfSettings';
import { UnitToggle } from '../settings/UnitToggle';
import { LanguageSwitcher } from '../settings/LanguageSwitcher';
import { AlgorithmPicker } from '../settings/AlgorithmPicker';
import { PieceList } from '../pieces/PieceList';
import { OffcutStock } from '../pieces/OffcutStock';
import { useTranslation } from '../../hooks/useTranslation';

/** `hiddenOnMobile` hides it below the md breakpoint, where App shows one panel at a time. */
export function Sidebar({ hiddenOnMobile = false }: { hiddenOnMobile?: boolean }) {
  const { t } = useTranslation();

  return (
    <aside className={`w-full md:w-72 flex-shrink-0 md:border-r border-line overflow-y-auto flex-col bg-surface-2 ${hiddenOnMobile ? 'hidden md:flex' : 'flex'}`}>
      <div className="p-4 space-y-5 flex-1">
        {/* Unit toggle at top */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono font-semibold uppercase tracking-widest text-muted">{t.settingsHeading}</span>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <UnitToggle />
          </div>
        </div>

        <MaterialManager />
        <KerfSettings />
        <AlgorithmPicker />

        <div className="border-t border-line pt-4">
          <PieceList />
        </div>

        <div className="border-t border-line pt-4">
          <OffcutStock />
        </div>
      </div>
    </aside>
  );
}
