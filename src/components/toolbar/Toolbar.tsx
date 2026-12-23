import { useEffect, useRef, useState } from 'react';
import { Undo2, Redo2, Save, FolderOpen, Download, FileDown, Sun, Moon } from 'lucide-react';
import { useStore as useZustand } from 'zustand';
import { useStore } from '../../store';
import { exportCsv } from '../../utils/csv';
import { useSaveLoad } from '../../hooks/useLocalStorage';
import { useTranslation } from '../../hooks/useTranslation';
import { ProjectLibrary } from './ProjectLibrary';
import { MAX_PDF_SHEETS } from '../../constants/defaults';

function CutMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="17" height="17" rx="1.5" stroke="currentColor" strokeWidth="1.4" className="text-line" />
      <path d="M2 13 L13 2" stroke="var(--color-accent)" strokeWidth="1.6" strokeDasharray="2.4 2" strokeLinecap="round" />
    </svg>
  );
}

export function Toolbar() {
  const { t, language } = useTranslation();
  const projectName = useStore(s => s.projectName);
  const setProjectName = useStore(s => s.setProjectName);
  const hasUnsavedChanges = useStore(s => s.hasUnsavedChanges);
  const darkMode = useStore(s => s.darkMode);
  const toggleDarkMode = useStore(s => s.toggleDarkMode);
  const pieces = useStore(s => s.pieces);
  const unit = useStore(s => s.unit);
  const materials = useStore(s => s.materials);
  const layout = useStore(s => s.layout);
  const { save, loadFromFile, exportToFile } = useSaveLoad();
  const [pdfAllOnOne, setPdfAllOnOne] = useState(false);
  const [showPdfOpts, setShowPdfOpts] = useState(false);
  const pdfPopoverRef = useRef<HTMLDivElement>(null);

  // projectName is a zundo-tracked/undo field (store/index.ts) — wiring this
  // input straight to setProjectName on every keystroke (as it used to) made
  // typing a name push one single-character undo entry per keystroke,
  // flooding the 100-entry cap and leaving Undo revert the rename one letter
  // at a time instead of the user's actual last edit. Every other text/number
  // field feeding this same tracked store (PieceForm's name, MaterialManager/
  // KerfSettings's numbers) already edits a local draft and commits once —
  // on submit or blur — instead of per keystroke; this just matches that.
  const [nameDraft, setNameDraft] = useState(projectName);
  // Reset the draft when the stored name changes from elsewhere (undo, loading
  // another project) — done during render, not in an effect, so there is no
  // extra render with the stale draft (React's "adjusting state on prop change").
  const [syncedName, setSyncedName] = useState(projectName);
  if (syncedName !== projectName) {
    setSyncedName(projectName);
    setNameDraft(projectName);
  }
  const commitName = () => {
    if (nameDraft !== projectName) setProjectName(nameDraft);
  };

  // ProjectLibrary's dialog (Radix) already closes on outside click and
  // Escape for free — this hand-rolled popover had neither, so the ONLY way
  // to back out of it (without actually generating a PDF) was clicking the
  // "PDF" button a second time. Scoped to a plain document listener instead
  // of Radix's Popover (not a current dependency here, unlike its Dialog)
  // to keep this fix to the existing toggle state rather than a library swap.
  useEffect(() => {
    if (!showPdfOpts) return;
    const closeIfOutside = (e: MouseEvent) => {
      if (!pdfPopoverRef.current?.contains(e.target as Node)) setShowPdfOpts(false);
    };
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPdfOpts(false);
    };
    document.addEventListener('mousedown', closeIfOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeIfOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [showPdfOpts]);

  // pastStates/futureStates come straight from zundo's own temporal store
  // (only used to disable the buttons), but the actual undo/redo calls go
  // through the main store's own undo()/redo() wrappers below, not zundo's
  // directly — see their definition in store/index.ts for why (recomputing
  // `layout`, which zundo's raw undo/redo never touches).
  const { pastStates, futureStates } = useZustand(useStore.temporal);
  const undo = useStore(s => s.undo);
  const redo = useStore(s => s.redo);

  const handlePdf = async () => {
    if (!layout) return;
    // generatePdf()'s default (one page per sheet) export path calls
    // doc.addPage() once per sheet in a single synchronous loop — reachable
    // through ordinary UI use (a few dozen piece types, each already at the
    // legal MAX_PIECE_QUANTITY, that don't pack efficiently together), no
    // CSV/import needed. See MAX_PDF_SHEETS's own comment for the measured
    // cost. Checked before the dynamic import below so an oversized layout
    // neither pays for loading the jsPDF chunk nor blocks the tab for
    // several seconds — just a clear warning instead.
    if (layout.sheets.length > MAX_PDF_SHEETS) {
      alert(t.pdfTooManySheetsWarning(layout.sheets.length, MAX_PDF_SHEETS));
      return;
    }
    try {
      // jsPDF + autotable are a heavy dependency only needed once someone
      // actually exports a PDF, so they're loaded on demand instead of
      // bloating the initial bundle every visitor downloads. That chunk can
      // fail to load — e.g. a stale page still open after a new deploy
      // replaced it — so this needs its own error handling rather than
      // failing as a silent, uncaught promise rejection.
      const { generatePdf } = await import('../../utils/pdf');
      // Re-read layout from the store here too, not the `layout` captured
      // in this closure at render time — the dynamic import above can take
      // a moment (slow connection, or simply its first load this session),
      // and fetching project fresh here but layout stale let a re-optimize
      // or piece edit in that window produce a PDF whose visual sheet pages
      // (built from the stale layout) silently dropped or mislabeled pieces
      // that drawSheet looks up by id against project.pieces (fresh).
      const currentLayout = useStore.getState().layout;
      if (!currentLayout) return;
      // The MAX_PDF_SHEETS check above only ever saw the STALE `layout`
      // captured in this closure at render time — it never re-runs against
      // `currentLayout` once it's actually read. A re-optimize that grows
      // the sheet count past the limit while the dynamic import above is
      // still pending (same race the comment on `currentLayout` already
      // guards for correctness) would otherwise sail straight past this
      // guard and into generatePdf()'s unthrottled doc.addPage() loop —
      // exactly the tab freeze MAX_PDF_SHEETS exists to prevent.
      if (currentLayout.sheets.length > MAX_PDF_SHEETS) {
        alert(t.pdfTooManySheetsWarning(currentLayout.sheets.length, MAX_PDF_SHEETS));
        return;
      }
      const project = useStore.getState().exportProject();
      await generatePdf(currentLayout, project, pdfAllOnOne, t.newProjectDefaultName, t.pdf);
      setShowPdfOpts(false);
    } catch {
      alert(t.pdfGenerationFailed);
    }
  };

  return (
    <header className="relative flex flex-wrap items-center gap-x-3 gap-y-2 pointer-coarse:gap-y-4 px-4 py-2.5 border-b border-line bg-surface">
      <h1 className="sr-only">{t.appHeading}</h1>
      {/* Logo */}
      <div className="flex items-center gap-2 mr-2">
        <CutMark />
        <input
          className="w-36 md:w-auto min-w-0 font-semibold text-ink bg-transparent border-none outline-none focus:ring-1 focus:ring-accent rounded-sm px-1 text-sm pointer-coarse:text-base"
          value={nameDraft}
          onChange={e => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
          title={t.renameProjectTitle}
          aria-label={t.projectNameLabel}
        />
        {hasUnsavedChanges && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-warn flex-shrink-0"
            title={t.unsavedChangesTitle}
            aria-label={t.unsavedChangesTitle}
            role="status"
          />
        )}
      </div>

      {/* Undo/Redo */}
      <div className="flex gap-1 pointer-coarse:gap-3">
        <button
          onClick={() => undo()}
          disabled={pastStates.length === 0}
          className="icon-btn"
          title={t.undoTitle}
          aria-label={t.undoLabel}
        >
          <Undo2 size={15} />
        </button>
        <button
          onClick={() => redo()}
          disabled={futureStates.length === 0}
          className="icon-btn"
          title={t.redoTitle}
          aria-label={t.redoLabel}
        >
          <Redo2 size={15} />
        </button>
      </div>

      <div className="w-px h-5 bg-line" />

      {/* Save / Load */}
      <ProjectLibrary />
      <button
        onClick={save}
        className={`icon-btn ${hasUnsavedChanges ? 'text-warn' : ''}`}
        title={hasUnsavedChanges ? t.saveProjectUnsavedTitle : t.saveProjectTitle}
        aria-label={hasUnsavedChanges ? t.saveProjectUnsavedTitle : t.saveProjectTitle}
      >
        <Save size={15} />
      </button>
      <label className="icon-btn relative cursor-pointer" title={t.importProjectFileTitle}>
        <FolderOpen size={15} />
        <input
          type="file"
          accept=".json,.rozkroj.json"
          aria-label={t.importProjectFileTitle}
          className="sr-only"
          onChange={e => { const f = e.target.files?.[0]; if (f) loadFromFile(f); e.target.value = ''; }}
        />
      </label>
      <button onClick={exportToFile} className="icon-btn" title={t.exportProjectFileTitle} aria-label={t.exportProjectFileTitle}>
        <Download size={15} />
      </button>

      <div className="w-px h-5 bg-line" />

      {/* CSV Export */}
      <button
        onClick={() => exportCsv(pieces, materials, unit, language)}
        disabled={pieces.length === 0}
        className="icon-btn"
        title={t.exportCsvTitle}
        aria-label={t.exportCsvTitle}
      >
        <FileDown size={15} />
      </button>

      {/* PDF. On phones the toolbar wraps and the button can end up near the
          left edge, so the popover hangs off the header there instead. */}
      <div className="md:relative" ref={pdfPopoverRef}>
        <button
          onClick={() => setShowPdfOpts(v => !v)}
          disabled={!layout || layout.sheets.length === 0}
          aria-expanded={showPdfOpts}
          className="tap flex items-center gap-1 px-3 py-1 rounded-md bg-accent text-accent-ink text-xs font-semibold tracking-wide hover:brightness-105 disabled:opacity-40 transition"
        >
          {t.pdfButton}
        </button>
        {showPdfOpts && (
          <div className="absolute right-4 top-full md:right-0 md:top-9 z-10 bg-surface border border-line rounded-lg shadow-lg p-3 w-52 space-y-2">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={pdfAllOnOne} onChange={e => setPdfAllOnOne(e.target.checked)} />
              {t.allSheetsOnOnePage}
            </label>
            <button onClick={handlePdf} className="w-full rounded-md bg-accent text-accent-ink px-3 py-1.5 pointer-coarse:py-2.5 text-sm font-medium hover:brightness-105">
              {t.downloadPdf}
            </button>
          </div>
        )}
      </div>

      <div className="flex-1" />

      {/* Dark mode */}
      <button onClick={toggleDarkMode} className="icon-btn" title={t.toggleThemeTitle} aria-label={t.toggleThemeTitle}>
        {darkMode ? <Sun size={15} /> : <Moon size={15} />}
      </button>
    </header>
  );
}
