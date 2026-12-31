// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PieceDefinition, SheetLayout } from '../../types';

// react-konva renders onto a real <canvas>, which jsdom doesn't implement —
// stub each primitive with a plain DOM element so this test can inspect
// what actually gets (re-)rendered without needing a canvas backend.
// Group is wrapped in vi.fn so its call count/args reveal exactly which
// piece(s) React re-rendered for a given state change.
const { GroupSpy, shapeProps } = vi.hoisted(() => ({
  GroupSpy: vi.fn(
    ({ name, onPointerClick, onPointerEnter, onPointerLeave, children }: {
      name?: string;
      onPointerClick?: () => void;
      onPointerEnter?: (e: unknown) => void;
      onPointerLeave?: (e: unknown) => void;
      children?: React.ReactNode;
    }) => (
      <div
        data-testid={name}
        onClick={onPointerClick}
        onPointerEnter={e => onPointerEnter?.({ evt: e.nativeEvent, target: {} })}
        onPointerLeave={e => onPointerLeave?.({ evt: e.nativeEvent, target: {} })}
      >
        {children}
      </div>
    )
  ),
  shapeProps: [] as { type: string; listening?: boolean; preventDefault?: boolean }[],
}));

vi.mock('react-konva', () => ({
  Stage: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Layer: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Group: GroupSpy,
  // Only the sheet background Rect takes a click handler (the deselect-on-empty-space
  // target) — render it as a clickable div so that path is testable too, while the
  // waste-overlay/piece-fill Rects (no handler) stay rendered as nothing, as before.
  Rect: ({ onPointerClick, ...props }: { onPointerClick?: () => void; preventDefault?: boolean }) => {
    shapeProps.push({ type: 'Rect', ...props });
    return onPointerClick ? <div data-testid="sheet-background" onClick={onPointerClick} /> : null;
  },
  Text: ({ text, ...props }: { text?: string }) => {
    shapeProps.push({ type: 'Text', ...props });
    return text ? <span>{text}</span> : null;
  },
  Line: (props: object) => {
    shapeProps.push({ type: 'Line', ...props });
    return null;
  },
}));

// A real (not mocked-out) zustand store, so setSelectedPieceId/setHoveredPieceId
// trigger the same subscription-driven re-render SheetCanvas gets in production
// — a plain mutable variable (as LayoutViewer.test.tsx uses for a component it
// treats as opaque) wouldn't exercise the re-render path this test is about.
vi.mock('../../store', async () => {
  const { create } = await vi.importActual<typeof import('zustand')>('zustand');
  const useStore = create<{
    pieces: PieceDefinition[];
    selectedPieceId: string | null;
    hoveredPieceId: string | null;
    darkMode: boolean;
    unit: 'mm' | 'inch';
    language: 'en' | 'pl';
    addOffcut: (materialId: string, w: number, h: number) => void;
    setSelectedPieceId: (id: string | null) => void;
    setHoveredPieceId: (id: string | null) => void;
  }>((set) => ({
    pieces: [],
    selectedPieceId: null,
    hoveredPieceId: null,
    darkMode: false,
    unit: 'mm',
    language: 'en',
    addOffcut: () => {},
    setSelectedPieceId: (id) => set({ selectedPieceId: id }),
    setHoveredPieceId: (id) => set({ hoveredPieceId: id }),
  }));
  return { useStore };
});

import { useStore } from '../../store';
import { SheetCanvas } from './SheetCanvas';

function piece(id: string, color: string): PieceDefinition {
  return {
    id, name: id, materialId: 'm1', width: 100, height: 100, quantity: 1,
    grain: 'none', rotationAllowed: true, priority: false,
    edgeBanding: { top: false, right: false, bottom: false, left: false }, color,
  };
}

function sheetWith(pieces: PieceDefinition[]): SheetLayout {
  return {
    sheetIndex: 0, materialId: 'm1', width: 2440, height: 1220,
    placedPieces: pieces.map((p, i) => ({
      definitionId: p.id, instanceIndex: i, x: i * 500, y: 0, width: 100, height: 100, rotated: false, sheetIndex: 0,
    })),
    freeRects: [], usableArea: 2440 * 1220, wastedArea: 0, wastePercent: 0,
  };
}

beforeEach(() => {
  useStore.setState({ pieces: [], selectedPieceId: null, hoveredPieceId: null, darkMode: false });
  GroupSpy.mockClear();
  shapeProps.length = 0;
});

afterEach(() => {
  cleanup();
});

describe('SheetCanvas', () => {
  it('only re-renders the hovered piece, not every other piece on the sheet', () => {
    const pieces = [piece('p1', '#4e79a7'), piece('p2', '#f28e2b'), piece('p3', '#59a14f')];
    useStore.setState({ pieces });
    const sheet = sheetWith(pieces);
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

    GroupSpy.mockClear();
    fireEvent.pointerEnter(screen.getByTestId('piece-p1-0'));

    const pieceCallNames = GroupSpy.mock.calls
      .map(call => (call[0] as { name?: string }).name)
      .filter((name): name is string => !!name?.startsWith('piece-'));

    // Hovering p1 changes ONLY p1's highlight — p2/p3's props are unchanged,
    // so their memoized component should not re-render (and hence not call
    // the Group spy again) at all.
    expect(pieceCallNames).toEqual(['piece-p1-0']);
  });

  it('still highlights the hovered piece correctly (sanity check)', () => {
    const pieces = [piece('p1', '#4e79a7'), piece('p2', '#f28e2b')];
    useStore.setState({ pieces });
    const sheet = sheetWith(pieces);
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

    fireEvent.pointerEnter(screen.getByTestId('piece-p1-0'));
    expect(useStore.getState().hoveredPieceId).toBe('p1');

    fireEvent.pointerLeave(screen.getByTestId('piece-p1-0'));
    expect(useStore.getState().hoveredPieceId).toBeNull();

    fireEvent.click(screen.getByTestId('piece-p2-1'));
    expect(useStore.getState().selectedPieceId).toBe('p2');
  });

  it('clears the selection when clicking empty sheet background', () => {
    const pieces = [piece('p1', '#4e79a7')];
    useStore.setState({ pieces, selectedPieceId: 'p1' });
    const sheet = sheetWith(pieces);
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

    fireEvent.click(screen.getByTestId('sheet-background'));
    expect(useStore.getState().selectedPieceId).toBeNull();
  });

  describe('touch', () => {
    it('does not leave a piece or a free area highlighted after a tap', () => {
      const pieces = [piece('p1', '#4e79a7')];
      useStore.setState({ pieces });
      const sheet = { ...sheetWith(pieces), freeRects: [{ x: 600, y: 0, width: 812, height: 400 }] };
      render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

      fireEvent.pointerEnter(screen.getByTestId('piece-p1-0'), { pointerType: 'touch' });
      expect(useStore.getState().hoveredPieceId).toBeNull();
      fireEvent.pointerEnter(screen.getByTestId('offcut-0'), { pointerType: 'touch' });
      expect(screen.queryByText(/Save as offcut:/)).toBeNull();
    });

    it('never blocks finger scrolling: every shape either ignores input or allows the default action', () => {
      const banded = { ...piece('p1', '#4e79a7'), edgeBanding: { top: true, right: true, bottom: true, left: true } };
      useStore.setState({ pieces: [banded] });
      const base = sheetWith([banded]);
      const sheet: SheetLayout = {
        ...base,
        placedPieces: [{ ...base.placedPieces[0], width: 720, height: 400 }],
        freeRects: [{ x: 800, y: 0, width: 812, height: 400 }],
      };
      render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

      expect(shapeProps.filter(s => s.listening !== false && s.preventDefault !== false)).toEqual([]);
      expect(shapeProps.filter(s => s.type === 'Rect').every(s => s.preventDefault === false)).toBe(true);
    });
  });

  describe('saving a free area as an offcut', () => {
    const sheetWithFree = (): SheetLayout => ({
      ...sheetWith([]),
      freeRects: [{ x: 600, y: 0, width: 812.6, height: 400.9 }],
    });

    it('shows the size on hover and saves it rounded down to whole mm after confirming', () => {
      const addOffcut = vi.fn();
      useStore.setState({ addOffcut });
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const sheet = sheetWithFree();
      render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

      fireEvent.pointerEnter(screen.getByTestId('offcut-0'));
      const label = screen.getByText(/Save as offcut:/).textContent!;
      expect(label).toContain('812');
      expect(label).toContain('400');

      fireEvent.click(screen.getByTestId('offcut-0'));
      expect(confirmSpy).toHaveBeenCalledWith(`${label}?`);
      expect(addOffcut).toHaveBeenCalledWith('m1', 812, 400);
      confirmSpy.mockRestore();
    });

    it('does not save when the confirmation is cancelled', () => {
      const addOffcut = vi.fn();
      useStore.setState({ addOffcut });
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const sheet = sheetWithFree();
      render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

      fireEvent.click(screen.getByTestId('offcut-0'));
      expect(addOffcut).not.toHaveBeenCalled();
      confirmSpy.mockRestore();
    });

    it('hides the label again when the pointer leaves', () => {
      const sheet = sheetWithFree();
      render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);
      fireEvent.pointerEnter(screen.getByTestId('offcut-0'));
      fireEvent.pointerLeave(screen.getByTestId('offcut-0'));
      expect(screen.queryByText(/Save as offcut:/)).toBeNull();
    });
  });

  it('labels a placed piece with its size, and marks a rotated one with ↻', () => {
    const p1 = piece('p1', '#4e79a7');
    useStore.setState({ pieces: [p1] });
    const base = sheetWith([p1]);
    const sheet: SheetLayout = {
      ...base,
      placedPieces: [{ ...base.placedPieces[0], width: 720, height: 400, rotated: true }],
    };
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);
    expect(screen.getByText('↻ p1')).toBeTruthy();
    expect(screen.getByText('720 × 400')).toBeTruthy();
  });

  it('labels a narrow, tall piece with a rotated name and size instead of leaving it blank', () => {
    const p1 = piece('p1', '#4e79a7');
    useStore.setState({ pieces: [p1] });
    const base = sheetWith([p1]);
    // 2440x1220 sheet fit to a 700x500 box scales by ~0.286 — a 40x1000mm strip
    // renders about 11px wide and 286px tall: too narrow for the normal
    // horizontal label (needs > 30px), but plenty tall for a rotated one.
    const sheet: SheetLayout = {
      ...base,
      placedPieces: [{ ...base.placedPieces[0], width: 40, height: 1000 }],
    };
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

    // The mock strips `text` out of the forwarded props (it's rendered as DOM text instead),
    // so the label's content is checked through the DOM and its rotation through shapeProps.
    expect(screen.getByText('p1 40 × 1000')).toBeTruthy();
    const vertical = (shapeProps as { type: string; rotation?: number }[]).find(
      s => s.type === 'Text' && s.rotation === -90
    );
    expect(vertical).toBeTruthy();
  });

  it('leaves a piece too small in both directions without any label', () => {
    const p1 = piece('p1', '#4e79a7');
    useStore.setState({ pieces: [p1] });
    const base = sheetWith([p1]);
    const sheet: SheetLayout = {
      ...base,
      placedPieces: [{ ...base.placedPieces[0], width: 20, height: 20 }],
    };
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);
    expect(screen.queryByText('p1')).toBeNull();
  });
});

describe('SheetCanvas cut sequence', () => {
  const cuts = [
    { x1: 0, y1: 600, x2: 2440, y2: 600 },
    { x1: 1200, y1: 0, x2: 1200, y2: 600 },
  ];

  it('draws numbered cut lines only when showCuts is on', () => {
    const sheet = { ...sheetWith([]), cuts };
    const { rerender } = render(<SheetCanvas sheet={sheet} sheetWidth={2440} sheetHeight={1220} />);
    expect(screen.queryAllByTestId('cut-line')).toHaveLength(0);
    rerender(<SheetCanvas sheet={sheet} sheetWidth={2440} sheetHeight={1220} showCuts />);
    const lines = screen.getAllByTestId('cut-line');
    expect(lines.map(l => l.textContent)).toEqual(['1', '2']);
    cleanup();
  });
});

describe('SheetCanvas ruler', () => {
  it('sits below the sheet, never on top of a piece placed along the bottom edge', () => {
    const sheet = sheetWith([]);
    const scale = 700 / 2440;
    const sheetBottomPx = Math.round(1220 * scale);
    render(<SheetCanvas sheet={sheet} sheetWidth={sheet.width} sheetHeight={sheet.height} />);

    // The ruler's own number labels are the only Text shapes centre-aligned.
    const rulerLabels = (shapeProps as { type: string; align?: string; y?: number }[]).filter(
      s => s.type === 'Text' && s.align === 'center'
    );
    expect(rulerLabels.length).toBeGreaterThan(0);
    for (const label of rulerLabels) {
      expect(label.y!).toBeGreaterThanOrEqual(sheetBottomPx);
    }
  });

  it('counts in the unit the project uses', () => {
    const sheet = sheetWith([]);
    const { unmount } = render(<SheetCanvas sheet={sheet} sheetWidth={2440} sheetHeight={1220} />);
    expect(screen.getByText('2400')).toBeTruthy();
    unmount();
    useStore.setState({ unit: 'inch' });
    render(<SheetCanvas sheet={sheet} sheetWidth={2440} sheetHeight={1220} />);
    expect(screen.getByText('96"')).toBeTruthy();
    expect(screen.queryByText('2400')).toBeNull();
    useStore.setState({ unit: 'mm' });
    cleanup();
  });
});
