import { useState } from 'react';
import { Pencil, Copy, Trash2, GripVertical } from 'lucide-react';
import { useStore } from '../../store';
import { useUnitDisplay } from '../../hooks/useUnitDisplay';
import type { PieceDefinition } from '../../types';
import { PieceForm } from './PieceForm';
import { edgeCount } from '../../utils/edgeBanding';
import { isHover } from '../../utils/pointer';
import { useTranslation } from '../../hooks/useTranslation';

interface Props {
  piece: PieceDefinition;
}

export function PieceRow({ piece }: Props) {
  const { t } = useTranslation();
  const removePiece = useStore(s => s.removePiece);
  const duplicatePiece = useStore(s => s.duplicatePiece);
  const setHoveredPieceId = useStore(s => s.setHoveredPieceId);
  const setSelectedPieceId = useStore(s => s.setSelectedPieceId);
  // Derived INSIDE the selector (not `s => s.selectedPieceId`, read raw and
  // compared to piece.id afterwards) — same reasoning as SheetCanvas's
  // isSelected/isHovered props: zustand decides whether to re-render a
  // subscriber by comparing the selector's OWN return value across states,
  // not anything derived from it afterwards. Reading the raw id meant every
  // row in the list shared the exact same subscribed value, so selecting
  // ANY row changed that value for ALL of them (e.g. null -> 'p1') and
  // re-rendered every row in a potentially large (CSV-imported, no upper
  // bound on distinct piece types) list — not just the one or two rows
  // whose own highlight actually flipped. Deriving the boolean here means
  // an unrelated row's selector output (false) truly stays unchanged.
  const isSelected = useStore(s => s.selectedPieceId === piece.id);
  const materials = useStore(s => s.materials);
  const unplacedCount = useStore(s => s.layout?.unplacedPieces?.filter(u => u.definitionId === piece.id).length ?? 0);
  const { format } = useUnitDisplay();
  const [editing, setEditing] = useState(false);
  const material = materials.find(m => m.id === piece.materialId);

  if (editing) {
    return (
      <div className="border border-accent rounded-lg overflow-hidden">
        <PieceForm editing={piece} onClose={() => setEditing(false)} />
      </div>
    );
  }

  const toggleSelected = () => setSelectedPieceId(isSelected ? null : piece.id);

  return (
    <div
      className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${isSelected ? 'border-accent bg-accent-soft' : 'border-line hover:border-muted'}`}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      onClick={toggleSelected}
      onKeyDown={e => {
        // The row can't be a real <button> — it contains the edit/duplicate/
        // delete buttons below, and nesting a button inside a button is
        // invalid HTML (browsers break the DOM instead of nesting it). This
        // is the standard role="button" + tabIndex + manual key handling
        // substitute, so the row stays reachable by Tab and operable via
        // Enter/Space like a real button, instead of only by mouse click.
        //
        // Keydown bubbles, so without this target check, pressing Enter/Space
        // while focus was on one of the three real <button>s below (Edit/
        // Duplicate/Delete) ALSO fired here: it toggled the row's selection
        // instead, and via preventDefault, suppressed that button's own
        // native Enter/Space-activates-click behavior — so e.g. pressing
        // Enter on "Delete" with keyboard focus silently did nothing but
        // toggle selection, never actually deleting the piece. Each button's
        // onClick already stopPropagation()s the mouse-click equivalent of
        // this; this is the keydown counterpart.
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleSelected();
        }
      }}
      onPointerEnter={e => { if (isHover(e)) setHoveredPieceId(piece.id); }}
      onPointerLeave={() => setHoveredPieceId(null)}
    >
      <GripVertical size={14} className="text-muted flex-shrink-0" />
      <div
        className="w-3 h-3 rounded-sm flex-shrink-0"
        style={{ backgroundColor: piece.color }}
      />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{piece.name}</div>
        <div className="text-xs font-mono tabular-nums text-muted">
          {format(piece.width)} × {format(piece.height)} × {piece.quantity}
          {material && materials.length > 1 && <span className="ml-1 font-sans">· {material.name}</span>}
          {piece.grain !== 'none' && <span className="ml-1 font-sans text-warn">⟶ {t.grainIndicator}</span>}
          {edgeCount(piece.edgeBanding) > 0 && <span className="ml-1 font-sans text-accent">▭ {t.edgeIndicator}</span>}
          {unplacedCount > 0 && <span className="ml-1 font-sans text-danger">⚠ {t.pieceUnplacedCount(unplacedCount)}</span>}
          {piece.priority && <span className="ml-1 font-sans text-warn">★</span>}
        </div>
      </div>
      <button
        onClick={e => { e.stopPropagation(); setEditing(true); }}
        className="tap [--tap-x:-4px] p-1 pointer-coarse:p-2 rounded-md hover:bg-surface-2 text-muted"
        title={t.editPieceTitle}
        aria-label={t.editPieceTitle}
      >
        <Pencil size={13} />
      </button>
      <button
        onClick={e => { e.stopPropagation(); duplicatePiece(piece.id); }}
        className="tap [--tap-x:-4px] p-1 pointer-coarse:p-2 rounded-md hover:bg-surface-2 text-muted"
        title={t.duplicatePieceTitle}
        aria-label={t.duplicatePieceTitle}
      >
        <Copy size={13} />
      </button>
      <button
        onClick={e => { e.stopPropagation(); removePiece(piece.id); }}
        className="tap [--tap-x:-4px] p-1 pointer-coarse:p-2 rounded-md hover:bg-danger-soft text-muted hover:text-danger"
        title={t.deletePieceTitle}
        aria-label={t.deletePieceTitle}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
}
