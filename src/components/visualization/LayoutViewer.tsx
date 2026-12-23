import { useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Scissors } from 'lucide-react';
import { useStore } from '../../store';
import { SheetCanvas } from './SheetCanvas';
import { useTranslation } from '../../hooks/useTranslation';

const ZOOM_LEVELS = [1, 1.5, 2, 3] as const;

export function LayoutViewer() {
  const { t } = useTranslation();
  const layout = useStore(s => s.layout);
  const materials = useStore(s => s.materials);
  const pieces = useStore(s => s.pieces);
  const projectId = useStore(s => s.projectId);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [zoomIdx, setZoomIdx] = useState(0);
  const zoom = ZOOM_LEVELS[zoomIdx];
  const [showCuts, setShowCuts] = useState(false);

  // sheetIdx is local view state, not reset by the store on its own. The
  // clamp below (against the CURRENT layout.sheets.length) already handles
  // an edit shrinking/growing the sheet count WITHIN the same project —
  // intentionally preserving whatever sheet the user was looking at. But
  // switching to a genuinely different project (New/Load/Duplicate/Delete-
  // active, all of which change projectId) should start that different
  // project's view at its first sheet, not silently land wherever the
  // clamp happens to put the OLD numeric index in the NEW layout — e.g.
  // leaving a 5-sheet project on sheet 4 and loading a 2-sheet project
  // would otherwise clamp straight to its LAST sheet instead of its first.
  // Adjusted during render (React's documented pattern for resetting state
  // on a prop/store change) rather than in an effect, which would cause an
  // extra, avoidable re-render.
  const [prevProjectId, setPrevProjectId] = useState(projectId);
  if (projectId !== prevProjectId) {
    setPrevProjectId(projectId);
    setSheetIdx(0);
    setZoomIdx(0);
  }

  if (!layout || layout.sheets.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted text-sm">
        {pieces.length === 0 ? t.addPiecesPrompt : t.computingLayout}
      </div>
    );
  }

  // Clamped against the raw sheetIdx state, which can go stale when the
  // piece list shrinks the layout to fewer sheets while viewing a later one.
  // Prev/Next below step from this clamped idx, not from sheetIdx directly —
  // otherwise the first click after a shrink would still land on the same
  // (already clamped) sheet, making the button look unresponsive.
  const idx = Math.min(sheetIdx, layout.sheets.length - 1);
  const sheet = layout.sheets[idx];
  const material = materials.find(m => m.id === sheet.materialId);

  return (
    <div className="flex flex-col gap-3">
      {/* Sheet navigation */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex items-center gap-2">
          <button
            disabled={idx === 0}
            onClick={() => setSheetIdx(idx - 1)}
            className="icon-btn !p-1"
            title={t.prevSheetTitle}
            aria-label={t.prevSheetTitle}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="text-sm font-medium font-mono tabular-nums whitespace-nowrap">
            {t.sheetCounter(idx + 1, layout.sheets.length)}
            {material && materials.length > 1 && <span className="text-muted font-normal font-sans"> — {material.name}</span>}
            {sheet.sourceOffcutId && (
              <span className="ml-1.5 text-[10px] font-sans font-semibold uppercase tracking-wide text-good align-middle">{t.offcutBadge}</span>
            )}
          </span>
          <button
            disabled={idx === layout.sheets.length - 1}
            onClick={() => setSheetIdx(idx + 1)}
            className="icon-btn !p-1"
            title={t.nextSheetTitle}
            aria-label={t.nextSheetTitle}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="flex items-center gap-1 pointer-coarse:gap-3" role="group" aria-label={t.zoomFit}>
          <button
            disabled={zoomIdx === 0}
            onClick={() => setZoomIdx(zoomIdx - 1)}
            className="icon-btn !p-1"
            title={t.zoomOut}
            aria-label={t.zoomOut}
          >
            <ZoomOut size={16} />
          </button>
          <button
            disabled={zoomIdx === 0}
            onClick={() => setZoomIdx(0)}
            className="tap text-xs font-mono tabular-nums px-1.5 py-0.5 rounded hover:bg-accent-soft disabled:hover:bg-transparent min-w-[3.5rem]"
            title={t.zoomFit}
          >
            {zoomIdx === 0 ? t.zoomFit : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            disabled={zoomIdx === ZOOM_LEVELS.length - 1}
            onClick={() => setZoomIdx(zoomIdx + 1)}
            className="icon-btn !p-1"
            title={t.zoomIn}
            aria-label={t.zoomIn}
          >
            <ZoomIn size={16} />
          </button>
        </div>

        {(sheet.cuts?.length ?? 0) > 0 && (
          <button
            onClick={() => setShowCuts(v => !v)}
            aria-pressed={showCuts}
            className={`tap flex items-center gap-1 text-xs px-2 py-0.5 rounded border ${showCuts ? 'bg-accent-soft border-accent' : 'border-line hover:bg-accent-soft'}`}
          >
            <Scissors size={14} />
            {t.showCuts}
          </button>
        )}

        <span className={`text-sm font-medium font-mono tabular-nums whitespace-nowrap ${sheet.wastePercent > 30 ? 'text-danger' : sheet.wastePercent > 15 ? 'text-warn' : 'text-good'}`}>
          {t.wastePercentOnSheet(sheet.wastePercent)}
        </span>
      </div>

      <SheetCanvas
        sheet={sheet}
        sheetWidth={sheet.width}
        sheetHeight={sheet.height}
        zoom={zoom}
        showCuts={showCuts}
      />

      {layout.unplacedPieces.length > 0 && (
        <div className="rounded-lg bg-danger-soft border border-danger/30 p-3 text-sm text-danger">
          {t.unplacedWarning(layout.unplacedPieces.length)}
        </div>
      )}
    </div>
  );
}
