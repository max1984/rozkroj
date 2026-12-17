// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LayoutViewer } from './LayoutViewer';
import type { LayoutResult, MaterialStock, PieceDefinition, SheetLayout } from '../../types';

let layout: LayoutResult | null = null;
let pieces: PieceDefinition[] = [];
let projectId = 'p1';
const materials: MaterialStock[] = [
  { id: 'm1', name: 'Chipboard', color: '#4e79a7', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
  { id: 'm2', name: 'MDF', color: '#f28e2b', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
];

vi.mock('../../store', () => ({
  useStore: (selector: (s: { layout: LayoutResult | null; materials: MaterialStock[]; pieces: PieceDefinition[]; projectId: string }) => unknown) =>
    selector({ layout, materials, pieces, projectId }),
}));

// SheetCanvas renders a real Konva <Stage>, which needs a canvas backend
// jsdom doesn't provide — stub it out to isolate LayoutViewer's own logic
// (sheet navigation, waste display, unplaced-pieces banner).
vi.mock('./SheetCanvas', () => ({
  SheetCanvas: ({ sheetWidth, sheetHeight, zoom, showCuts }: { sheetWidth: number; sheetHeight: number; zoom?: number; showCuts?: boolean }) => (
    <div data-testid="sheet-canvas" data-zoom={zoom} data-show-cuts={String(!!showCuts)}>{sheetWidth}x{sheetHeight}</div>
  ),
}));

function sheet(overrides: Partial<SheetLayout> = {}): SheetLayout {
  return {
    sheetIndex: 0, materialId: 'm1', width: 1000, height: 800,
    placedPieces: [], freeRects: [], usableArea: 800000, wastedArea: 80000, wastePercent: 10,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  layout = null;
  pieces = [];
  projectId = 'p1';
});

describe('LayoutViewer', () => {
  it('prompts to add pieces when there are none yet', () => {
    render(<LayoutViewer />);
    expect(screen.getByText('Add pieces to see the layout')).toBeTruthy();
  });

  it('shows a computing message when pieces exist but no layout is ready', () => {
    pieces = [{ id: 'p1', name: 'A', materialId: 'm1', width: 100, height: 100, quantity: 1, grain: 'none', rotationAllowed: true, priority: false, edgeBanding: { top: false, right: false, bottom: false, left: false }, color: '#000' }];
    render(<LayoutViewer />);
    expect(screen.getByText('Computing layout…')).toBeTruthy();
  });

  it('offers the cut sequence toggle only for a sheet that has cuts', () => {
    layout = {
      sheets: [sheet({ cuts: [{ x1: 0, y1: 400, x2: 1000, y2: 400 }] }), sheet({ sheetIndex: 1 })],
      unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0,
    };
    render(<LayoutViewer />);
    const toggle = screen.getByRole('button', { name: /Cut sequence/ });
    expect(screen.getByTestId('sheet-canvas').dataset.showCuts).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('sheet-canvas').dataset.showCuts).toBe('true');
    fireEvent.click(screen.getByLabelText('Next sheet'));
    expect(screen.queryByRole('button', { name: /Cut sequence/ })).toBeNull();
  });

  it('renders the first sheet by default with its dimensions', () => {
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    render(<LayoutViewer />);
    expect(screen.getByText('Sheet 1 / 2')).toBeTruthy();
    expect(screen.getByTestId('sheet-canvas').textContent).toBe('1000x800');
  });

  it('navigates to the next and previous sheet', () => {
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1, width: 500, height: 500 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    render(<LayoutViewer />);
    const [prevBtn, nextBtn] = screen.getAllByRole('button');

    fireEvent.click(nextBtn);
    expect(screen.getByText('Sheet 2 / 2')).toBeTruthy();
    expect((nextBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(prevBtn);
    expect(screen.getByText('Sheet 1 / 2')).toBeTruthy();
    expect((prevBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('responds to Prev on the first click after the sheet count shrinks while viewing a later sheet', () => {
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1 }), sheet({ sheetIndex: 2 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    const { rerender } = render(<LayoutViewer />);
    const [, nextBtn] = screen.getAllByRole('button');
    fireEvent.click(nextBtn);
    fireEvent.click(nextBtn);
    expect(screen.getByText('Sheet 3 / 3')).toBeTruthy();

    // Fewer pieces now need only 2 sheets — the view clamps to the last one.
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    rerender(<LayoutViewer />);
    expect(screen.getByText('Sheet 2 / 2')).toBeTruthy();

    const [prevBtn] = screen.getAllByRole('button');
    fireEvent.click(prevBtn);
    expect(screen.getByText('Sheet 1 / 2')).toBeTruthy();
  });

  it('resets to the first sheet when switching to a different project, even if that project has fewer sheets', () => {
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1 }), sheet({ sheetIndex: 2 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    const { rerender } = render(<LayoutViewer />);
    const [, nextBtn] = screen.getAllByRole('button');
    fireEvent.click(nextBtn);
    fireEvent.click(nextBtn);
    expect(screen.getByText('Sheet 3 / 3')).toBeTruthy();

    // A different project with fewer sheets loads — the clamp alone would
    // land on its LAST sheet (same numeric index), not its first.
    projectId = 'p2';
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    rerender(<LayoutViewer />);
    expect(screen.getByText('Sheet 1 / 2')).toBeTruthy();
  });

  it('shows the offcut badge only for a sheet sourced from an offcut', () => {
    layout = { sheets: [sheet({ sourceOffcutId: 'o1' })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    render(<LayoutViewer />);
    expect(screen.getByText('offcut')).toBeTruthy();
  });

  it('shows the material name only when there is more than one material', () => {
    layout = { sheets: [sheet({ materialId: 'm1' })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    render(<LayoutViewer />);
    expect(screen.getByText(/Chipboard/)).toBeTruthy();
  });

  it('shows an unplaced-pieces warning when some pieces could not fit', () => {
    layout = { sheets: [sheet()], unplacedPieces: [{ definitionId: 'p1', instanceIndex: 0 }], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    render(<LayoutViewer />);
    expect(screen.getByText(/1 piece could not be placed/)).toBeTruthy();
  });

  it('pluralizes the unplaced-pieces warning for more than one piece', () => {
    layout = {
      sheets: [sheet()],
      unplacedPieces: [{ definitionId: 'p1', instanceIndex: 0 }, { definitionId: 'p2', instanceIndex: 0 }],
      totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0,
    };
    render(<LayoutViewer />);
    expect(screen.getByText(/2 pieces could not be placed/)).toBeTruthy();
  });

  it('exposes accessible names for the icon-only sheet navigation buttons', () => {
    layout = { sheets: [sheet(), sheet({ sheetIndex: 1 })], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
    render(<LayoutViewer />);
    expect(screen.getByLabelText('Previous sheet')).toBeTruthy();
    expect(screen.getByLabelText('Next sheet')).toBeTruthy();
  });

  describe('zoom', () => {
    const zoomOf = () => screen.getByTestId('sheet-canvas').getAttribute('data-zoom');

    it('starts at fit, steps through the levels and back, and Fit resets', () => {
      layout = { sheets: [sheet()], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
      pieces = [];
      render(<LayoutViewer />);
      const zoomIn = screen.getByLabelText('Zoom in') as HTMLButtonElement;
      const zoomOut = screen.getByLabelText('Zoom out') as HTMLButtonElement;

      expect(zoomOf()).toBe('1');
      expect(zoomOut.disabled).toBe(true);

      fireEvent.click(zoomIn);
      expect(zoomOf()).toBe('1.5');
      expect(screen.getByText('150%')).toBeTruthy();
      fireEvent.click(zoomIn);
      fireEvent.click(zoomIn);
      expect(zoomOf()).toBe('3');
      expect(zoomIn.disabled).toBe(true);

      fireEvent.click(zoomOut);
      expect(zoomOf()).toBe('2');
      fireEvent.click(screen.getByText('200%'));
      expect(zoomOf()).toBe('1');
      expect(screen.getByText('Fit')).toBeTruthy();
    });

    it('resets to fit when switching to a different project', () => {
      layout = { sheets: [sheet()], unplacedPieces: [], totalWastePercent: 10, materialUsage: [], totalCost: 0, computedAt: 0 };
      const { rerender } = render(<LayoutViewer />);
      fireEvent.click(screen.getByLabelText('Zoom in'));
      expect(zoomOf()).toBe('1.5');
      projectId = 'p2';
      rerender(<LayoutViewer />);
      expect(zoomOf()).toBe('1');
    });
  });
});
