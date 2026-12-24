import type { Translations } from '../types';
import { MAX_PIECE_QUANTITY } from '../../constants/defaults';

export const de: Translations = {
  // Toolbar
  renameProjectTitle: 'Klicken, um Projektnamen zu ändern',
  projectNameLabel: 'Projektname',
  undoTitle: 'Rückgängig (⌘Z)',
  undoLabel: 'Rückgängig',
  redoTitle: 'Wiederholen (⌘⇧Z)',
  redoLabel: 'Wiederholen',
  saveProjectTitle: 'Projekt speichern',
  saveProjectUnsavedTitle: 'Projekt speichern (ungespeicherte Änderungen)',
  importProjectFileTitle: 'Projektdatei importieren',
  exportProjectFileTitle: 'Projektdatei exportieren',
  exportCsvTitle: 'Zuschnittliste als CSV exportieren',
  pdfButton: 'PDF',
  allSheetsOnOnePage: 'Alle Platten auf einer Seite',
  downloadPdf: 'PDF herunterladen',
  toggleThemeTitle: 'Design umschalten',
  unsavedChangesTitle: 'Ungespeicherte Änderungen',
  languageSwitcherTitle: 'Sprache',

  // ProjectLibrary
  projectLibraryTitle: 'Projektbibliothek',
  closeDialogTitle: 'Schließen',
  projectsHeading: 'Projekte',
  saveCurrent: 'Aktuelles speichern',
  newProject: 'Neu',
  duplicateProject: 'Duplizieren',
  noSavedProjects: 'Noch keine gespeicherten Projekte. Klicken Sie auf „Aktuelles speichern", um dieses hinzuzufügen.',
  currentLabel: 'aktuell',
  deleteProjectTitle: 'Projekt löschen',
  defaultProjectName: 'Mein Projekt',
  newProjectDefaultName: 'Neues Projekt',
  defaultMaterialName: 'Spanplatte 18mm',
  duplicateSuffix: (name) => `${name} (Kopie)`,

  // Sidebar
  settingsHeading: 'Einstellungen',
  mobileTabSettings: 'Einstellungen & Teile',
  mobileTabLayout: 'Zuschnittplan',
  appHeading: 'Plattenzuschnitt',
  mobileTabsLabel: 'Ansicht',
  unitSwitcherTitle: 'Einheit',

  // MaterialManager
  materialsHeading: 'Materialien',
  addMaterialTitle: 'Material hinzufügen',
  nameLabel: 'Name',
  sheetSizeLabel: 'Plattengröße',
  customOption: 'Benutzerdefiniert',
  widthWithUnit: (unit) => `Breite (${unit})`,
  heightWithUnit: (unit) => `Höhe (${unit})`,
  pricePerSheetLabel: 'Preis pro Platte',
  pieceCountUsingMaterial: (count) => `${count} Teil${count !== 1 ? 'e' : ''} verwend${count !== 1 ? 'en' : 'et'} dieses Material`,
  removeMaterialTitle: 'Material entfernen',

  // KerfSettings
  freshEdgeLabel: 'Frische Kante',
  trimPerSideLabel: 'Zuschnitt pro Seite',
  sawKerfLabel: 'Sägeblattstärke',

  // AlgorithmPicker
  cutModeLabel: 'Schnittmodus',
  optimalLabel: 'Optimal',
  optimalDesc: 'Beste Materialausnutzung',
  easyCutLabel: 'Einfacher Schnitt',
  easyCutDesc: 'Sequenzielle Sägeschnitte',
  guillotineLabel: 'Guillotine',
  guillotineDesc: 'Nur durchgehende Schnitte (Formatkreissäge)',

  // PieceList
  piecesHeading: 'Teile',
  totalCount: (count) => `(${count} insgesamt)`,
  importCsvTitle: 'CSV importieren',
  addPieceTitle: 'Teil hinzufügen',
  noPiecesYet: 'Noch keine Teile.',
  addFirstPiece: 'Erstes Teil hinzufügen',

  // PieceForm
  nameOptionalLabel: 'Name (optional)',
  namePlaceholder: 'z. B. Linke Seite',
  materialLabel: 'Material',
  qtyLabel: 'Menge',
  grainDirectionLabel: 'Faserrichtung',
  grainNone: 'Keine',
  grainHorizontal: 'Horizontal (Breitenrichtung)',
  grainVertical: 'Vertikal (Höhenrichtung)',
  allowRotation: 'Drehung erlauben',
  rotationDisabledByGrainHint: 'Die Drehung wird automatisch deaktiviert, wenn eine Faserrichtung festgelegt ist',
  priorityPiece: 'Prioritätsteil',
  updateButton: 'Aktualisieren',
  addPieceButton: 'Teil hinzufügen',
  cancelButton: 'Abbrechen',

  // PieceRow
  grainIndicator: 'Faser',
  edgeIndicator: 'Kante',
  pieceUnplacedCount: (count) => `${count} nicht platziert`,
  editPieceTitle: 'Teil bearbeiten',
  duplicatePieceTitle: 'Teil duplizieren',
  deletePieceTitle: 'Teil löschen',

  // EdgeBandingPicker
  edgeBandingLabel: 'Kantenumleimung',
  edgeBandingHint: '(Kanten anklicken zum Umleimen)',
  topEdge: 'Obere Kante',
  bottomEdge: 'Untere Kante',
  leftEdge: 'Linke Kante',
  rightEdge: 'Rechte Kante',

  // OffcutStock
  offcutStockHeading: 'Reststücklager',
  saveOffcuts: 'Reststücke speichern',
  saveAsOffcut: (size) => `Als Reststück speichern: ${size}`,
  saveOffcutsTitle: 'Alle aktuellen Reststücke als Lagerbestand speichern',
  noSavedOffcuts: 'Keine gespeicherten Reststücke. Klicken Sie nach der Optimierung auf „Reststücke speichern", um Restteile wiederzuverwenden — gespeicherte Reststücke werden vor dem Zuschnitt einer neuen Platte verwendet.',
  removeOffcutTitle: 'Reststück entfernen',

  // LayoutViewer
  addPiecesPrompt: 'Teile hinzufügen, um das Layout zu sehen',
  computingLayout: 'Layout wird berechnet…',
  sheetCounter: (idx, total) => `Platte ${idx} / ${total}`,
  prevSheetTitle: 'Vorherige Platte',
  nextSheetTitle: 'Nächste Platte',
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  zoomFit: 'Einpassen',
  showCuts: 'Schnittfolge',
  pdf: {
    edgeCodes: ['O', 'R', 'U', 'L'],
    kerf: 'Schnittfuge',
    sheetsNeeded: 'Benötigte Platten',
    totalWaste: 'Verschnitt gesamt',
    materialCost: 'Materialkosten',
    edgeBanding: 'Kantenband',
    name: 'Name',
    material: 'Material',
    width: 'Breite',
    height: 'Höhe',
    qty: 'Anz.',
    grain: 'Maserung',
    rotation: 'Drehung',
    priority: 'Priorität',
    edges: 'Kanten',
    yes: 'Ja',
    no: 'Nein',
    grainValues: { none: 'keine', horizontal: 'horizontal', vertical: 'vertikal' },
    sheets: 'Platten',
    cost: 'Kosten',
    sheetTitle: (n, waste) => `Platte ${n} — ${waste}% Verschnitt`,
    offcut: 'Reststück',
    cutLegend: 'Blaue gestrichelte Linien: Schnittfolge, in nummerierter Reihenfolge schneiden.',
    unitNames: { mm: 'mm', inch: 'Zoll' },
    unplaced: 'Nicht platziert, auf keiner Platte',
  },
  offcutBadge: 'Reststück',
  wastePercentOnSheet: (pct) => `${pct}% Verschnitt auf dieser Platte`,
  unplacedWarning: (count) => `⚠ ${count} Teil${count !== 1 ? 'e' : ''} konnte${count !== 1 ? 'n' : ''} nicht platziert werden (zu groß für die Platte)`,

  // SummaryPanel
  sheetsLabel: 'Platten',
  offcutSuffix: (count) => ` +${count} Reststück${count !== 1 ? 'e' : ''}`,
  totalWasteLabel: 'Gesamtverschnitt',
  materialCostLabel: 'Materialkosten',
  unplacedLabel: 'Nicht platziert',

  // ErrorBoundary
  somethingWentWrong: 'Etwas ist schiefgelaufen',
  errorDescription: 'Rozkroj ist auf einen unerwarteten Fehler gestoßen und kann nicht fortfahren. Ihr zuletzt gespeichertes Projekt ist weiterhin sicher in der Projektbibliothek — ein Neuladen geht nicht verloren.',
  reloadButton: 'Neu laden',

  // Alerts / confirms
  unsavedChangesConfirm: 'Sie haben ungespeicherte Änderungen, die verloren gehen. Fortfahren?',
  duplicateUnsavedChangesConfirm: 'Sie haben ungespeicherte Änderungen. Sie werden in das Duplikat übernommen, aber nicht in diesem Projekt gespeichert, wenn Sie es nicht zuerst speichern. Fortfahren?',
  deleteProjectConfirm: (name) => `„${name}" löschen? Dies kann nicht rückgängig gemacht werden.`,
  saveFailed: 'Speichern fehlgeschlagen — der Browserspeicher ist möglicherweise voll oder nicht verfügbar.',
  duplicateSaveFailed: 'Speichern des Duplikats fehlgeschlagen — der Browserspeicher ist möglicherweise voll oder nicht verfügbar.',
  invalidProjectFile: 'Ungültige Projektdatei.',
  couldNotReadFile: 'Datei konnte nicht gelesen werden.',
  loadProjectFailed: 'Dieses Projekt konnte nicht geladen werden — die gespeicherten Daten im Browserspeicher sind möglicherweise beschädigt.',
  csvUnmatchedMaterialWarning: (count) =>
    `${count} Teil${count !== 1 ? 'e' : ''} hatte${count !== 1 ? 'n' : ''} ein Material, das zu keinem vorhandenen Material passte, und wurde${count !== 1 ? 'n' : ''} stattdessen dem Standard zugewiesen.`,
  csvInvalidDimensionWarning: (count) =>
    `${count} Zeile${count !== 1 ? 'n' : ''} hatte${count !== 1 ? 'n' : ''} eine fehlende oder nicht-numerische Breite/Höhe und wurde${count !== 1 ? 'n' : ''} übersprungen.`,
  csvInvalidGrainWarning: (count) =>
    `${count} Teil${count !== 1 ? 'e' : ''} hatte${count !== 1 ? 'n' : ''} einen nicht erkannten Grain-Wert und wurde${count !== 1 ? 'n' : ''} stattdessen auf „keine" gesetzt.`,
  csvExcessiveQuantityWarning: (count) =>
    `${count} Zeile${count !== 1 ? 'n' : ''} hatte${count !== 1 ? 'n' : ''} eine Menge über ${MAX_PIECE_QUANTITY} und wurde${count !== 1 ? 'n' : ''} auf dieses Limit begrenzt.`,
  csvParseError: 'CSV-Datei konnte nicht gelesen werden. Überprüfen Sie die Spaltennamen.',
  pdfGenerationFailed: 'PDF-Erstellung fehlgeschlagen. Falls die App gerade aktualisiert wurde, laden Sie die Seite neu.',
  pdfTooManySheetsWarning: (count, max) =>
    `Dieses Layout benötigt ${count} Blätter, mehr als das PDF-Export-Limit von ${max} Blättern. Verringern Sie die Mengen oder teilen Sie das Projekt für den Export.`,
};
