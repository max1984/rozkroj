import { memo, useEffect, useRef, useState } from 'react';
import type { KonvaEventObject } from 'konva/lib/Node';
import { Stage, Layer, Rect, Text, Line, Group } from 'react-konva';
import { useStore } from '../../store';
import type { FreeRect, PieceDefinition, PlacedPiece, SheetLayout } from '../../types';
import { useUnitDisplay } from '../../hooks/useUnitDisplay';
import { useTranslation } from '../../hooks/useTranslation';
import { mapEdgeBandingForRotation } from '../../utils/edgeBanding';
import { gridIntervalMm } from '../../utils/canvasGrid';
import { labelColorOn } from '../../utils/colors';
import { effectiveGrain, fitMonoFontSize, MIN_FONT_SIZE, monoTextFits, pieceDimsLabel } from '../../utils/pieceLabels';
import { isHover } from '../../utils/pointer';

interface Props {
  sheet: SheetLayout;
  sheetWidth: number;
  sheetHeight: number;
  /** Multiplier on top of the fit-to-box scale; the wrapper scrolls to pan when > 1. */
  zoom?: number;
  /** Draw the guillotine cut sequence (sheet.cuts) as numbered dashed lines. */
  showCuts?: boolean;
}

const CANVAS_MAX_W = 700;
const CANVAS_MAX_H = 500;
/** Strip below the sheet reserved for the ruler, so its ticks never sit on top of a piece. */
const RULER_H = 20;

const PALETTE = {
  light: { sheetBg: '#ffffff', grid: '#e3e8e9', waste: 'rgba(179,38,30,0.07)', wasteStroke: 'rgba(179,38,30,0.28)', ruler: '#546567', highlight: '#c44813', banding: '#c44813', cut: '#2563eb' },
  dark: { sheetBg: '#1a2224', grid: '#263032', waste: 'rgba(239,107,92,0.1)', wasteStroke: 'rgba(239,107,92,0.32)', ruler: '#8ea3a5', highlight: '#ff7c3e', banding: '#ff7c3e', cut: '#60a5fa' },
};

// Input on the canvas:
// - Handlers are pointer events. Konva's `click` is mouse-only and its `tap` also fires at the
//   end of a scroll; a pointer that starts scrolling is cancelled, so it never clicks.
// - Interactive shapes set preventDefault={false}. Konva otherwise cancels every touchstart that
//   lands on a listening shape, and a zoomed sheet could not be panned with a finger. Konva reads
//   it from the shape that was hit, so setting it on a Group has no effect.
// - Decorations (grid, ruler, labels, banding) don't listen, so they can't swallow a tap.
export function SheetCanvas({ sheet, sheetWidth, sheetHeight, zoom = 1, showCuts = false }: Props) {
  const pieces = useStore(s => s.pieces);
  const selectedPieceId = useStore(s => s.selectedPieceId);
  const hoveredPieceId = useStore(s => s.hoveredPieceId);
  const setSelectedPieceId = useStore(s => s.setSelectedPieceId);
  const setHoveredPieceId = useStore(s => s.setHoveredPieceId);
  const darkMode = useStore(s => s.darkMode);
  const addOffcut = useStore(s => s.addOffcut);
  const c = darkMode ? PALETTE.dark : PALETTE.light;
  const { format, unit } = useUnitDisplay();
  const { t } = useTranslation();
  const [hoveredFree, setHoveredFree] = useState<number | null>(null);
  // "Fit" means fit the box the canvas sits in: on a phone that is far narrower than 700 px.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(CANVAS_MAX_W);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setBoxWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const maxW = Math.max(200, Math.min(CANVAS_MAX_W, boxWidth - 2));

  const scale = Math.min(maxW / sheetWidth, CANVAS_MAX_H / sheetHeight) * zoom;
  const canvasW = Math.round(sheetWidth * scale);
  const canvasH = Math.round(sheetHeight * scale);
  const stageH = canvasH + RULER_H;

  const pieceMap = new Map(pieces.map(p => [p.id, p]));
  const gridStep = gridIntervalMm(sheetWidth, unit);

  return (
    <div ref={wrapRef} className="overflow-auto">
      <Stage width={canvasW} height={stageH} className="border border-line rounded-lg">
        <Layer>
          {/* Sheet + ruler strip background — also doubles as the "click empty space to
              deselect" target, since pieces never cover the whole sheet and there is
              otherwise no way to clear a selection made by clicking a piece except
              clicking that same piece again. */}
          <Rect
            x={0} y={0} width={canvasW} height={stageH} fill={c.sheetBg}
            preventDefault={false}
            onPointerClick={() => setSelectedPieceId(null)}
          />

          {/* Blueprint grid */}
          {Array.from({ length: Math.floor(sheetWidth / gridStep) + 1 }, (_, i) => i * gridStep).map(mm => (
            <Line key={`gx-${mm}`} points={[mm * scale, 0, mm * scale, canvasH]} stroke={c.grid} strokeWidth={1} listening={false} />
          ))}
          {Array.from({ length: Math.floor(sheetHeight / gridStep) + 1 }, (_, i) => i * gridStep).map(mm => (
            <Line key={`gy-${mm}`} points={[0, mm * scale, canvasW, mm * scale]} stroke={c.grid} strokeWidth={1} listening={false} />
          ))}

          {/* Waste areas (free rects) — click one to save it to offcut stock */}
          {sheet.freeRects.map((fr, i) => (
            <FreeRectShape
              key={`fr-${i}`}
              index={i}
              fr={fr}
              scale={scale}
              hovered={hoveredFree === i}
              label={t.saveAsOffcut(`${format(Math.floor(fr.width))} × ${format(Math.floor(fr.height))}`)}
              fill={c.waste}
              stroke={hoveredFree === i ? c.highlight : c.wasteStroke}
              textColor={c.ruler}
              onHover={setHoveredFree}
              onSave={(label) => {
                if (!window.confirm(`${label}?`)) return;
                addOffcut(sheet.materialId, Math.floor(fr.width), Math.floor(fr.height));
                setHoveredFree(null);
              }}
            />
          ))}

          {/* Placed pieces */}
          {sheet.placedPieces.map((pp) => {
            const def = pieceMap.get(pp.definitionId);
            if (!def) return null;
            return (
              <PlacedPieceShape
                key={`${pp.definitionId}-${pp.instanceIndex}`}
                pp={pp}
                def={def}
                scale={scale}
                isSelected={selectedPieceId === pp.definitionId}
                isHovered={hoveredPieceId === pp.definitionId}
                highlightColor={c.highlight}
                bandingColor={c.banding}
                sheetColor={c.sheetBg}
                unit={unit}
                onSelect={setSelectedPieceId}
                onHover={setHoveredPieceId}
              />
            );
          })}

          {/* Cut sequence (guillotine only): numbered in the order the cuts can be made */}
          {showCuts && sheet.cuts?.map((cut, i) => {
            // Badge at the start of the cut, kept inside the canvas for cuts along an edge.
            const bx = Math.min(cut.x1 * scale + 2, canvasW - 20);
            const by = Math.min(cut.y1 * scale + 2, canvasH - 16);
            return (
              <Group key={`cut-${i}`} listening={false} name="cut-line">
                <Line
                  points={[cut.x1 * scale, cut.y1 * scale, cut.x2 * scale, cut.y2 * scale]}
                  stroke={c.cut} strokeWidth={2} dash={[6, 4]}
                />
                <Rect x={bx} y={by} width={18} height={14} cornerRadius={3} fill={c.cut} />
                <Text x={bx} y={by + 1} width={18} align="center" text={String(i + 1)} fontSize={10} fill="#ffffff" />
              </Group>
            );
          })}

          {/* Ruler - bottom */}
          <RulerBottom sheetWidth={sheetWidth} canvasH={canvasH} scale={scale} color={c.ruler} unit={unit} />
        </Layer>
      </Stage>
    </div>
  );
}

function setCursor(e: KonvaEventObject<PointerEvent>, cursor: string) {
  const container = e.target.getStage?.()?.container();
  if (container) container.style.cursor = cursor;
}

function FreeRectShape({ index, fr, scale, hovered, label, fill, stroke, textColor, onHover, onSave }: {
  index: number; fr: FreeRect; scale: number; hovered: boolean; label: string;
  fill: string; stroke: string; textColor: string;
  onHover: (i: number | null) => void; onSave: (label: string) => void;
}) {
  const w = fr.width * scale;
  const h = fr.height * scale;
  return (
    <Group
      name={`offcut-${index}`}
      onPointerClick={() => onSave(label)}
      onPointerEnter={(e: KonvaEventObject<PointerEvent>) => {
        if (!isHover(e.evt)) return;
        onHover(index);
        setCursor(e, 'pointer');
      }}
      onPointerLeave={(e: KonvaEventObject<PointerEvent>) => { onHover(null); setCursor(e, 'default'); }}
    >
      <Rect x={fr.x * scale} y={fr.y * scale} width={w} height={h} fill={fill} stroke={stroke}
        strokeWidth={hovered ? 1.5 : 0.5} dash={[4, 4]} preventDefault={false} />
      {hovered && w > 60 && h > 14 && (
        <Text x={fr.x * scale + 3} y={fr.y * scale + h / 2 - 5} width={w - 6} text={label}
          fontSize={10} fontFamily="IBM Plex Mono, monospace" fill={textColor} align="center" ellipsis listening={false} />
      )}
    </Group>
  );
}

// A sheet packed with a few small piece types at the already-legal
// MAX_PIECE_QUANTITY (1000 each) can easily place several thousand pieces on
// a single sheet (e.g. three 30×30mm piece types at qty 1000 already place
// 2628 on one 2440×1220mm sheet; a few more, smaller, piece types reach tens
// of thousands). Before this component existed, every one of those pieces
// was rendered inline inside SheetCanvas's own map() — so hovering or
// selecting ANY single piece re-ran that whole map and recreated every
// other piece's Group/Rect/Text/overlay too, even though their own props
// never changed. Extracting each piece into its own memo'd component means
// a hover/select change that doesn't affect a given piece's own highlight
// state skips it entirely (see SheetCanvas's stable onSelect/onHover
// props — both are the store's setters directly, not re-created per render).
interface PlacedPieceShapeProps {
  pp: PlacedPiece;
  def: PieceDefinition;
  scale: number;
  isSelected: boolean;
  isHovered: boolean;
  highlightColor: string;
  bandingColor: string;
  /** Sheet background, which shows through the slightly transparent pieces. */
  sheetColor: string;
  unit: 'mm' | 'inch';
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
}

const PlacedPieceShape = memo(function PlacedPieceShape({
  pp, def, scale, isSelected, isHovered, highlightColor, bandingColor, sheetColor, unit, onSelect, onHover,
}: PlacedPieceShapeProps) {
  const highlight = isSelected || isHovered;
  const x = pp.x * scale;
  const y = pp.y * scale;
  const w = pp.width * scale;
  const h = pp.height * scale;
  const twoLines = w > 40 && h > 30;
  const name = pp.rotated ? `↻ ${def.name}` : def.name;
  const dims = pieceDimsLabel(pp.width, pp.height, unit);
  const fontSize = fitMonoFontSize(name, w - 6, Math.min(11, w / 5, h / 2));
  // Too narrow for a horizontal label (e.g. an edge strip): run the name bottom-to-top along
  // the long side instead, the way the PDF export already rotates it to fit. Which orientation
  // wins is decided by which gives the bigger (more legible) font for the SAME text (the name),
  // not just by a fixed width cutoff — a piece just past the horizontal cutoff can still be too
  // narrow to read well, and would otherwise lose out to a slightly narrower piece that takes
  // the roomier vertical branch instead.
  const canHorizontal = w > 30 && h > 16;
  const canVertical = h > 30 && w > 10;
  const fontSizeHName = canHorizontal ? fitMonoFontSize(name, w - 6, Math.min(11, w / 5, h / 2)) : 0;
  const fontSizeVName = canVertical ? fitMonoFontSize(name, h - 6, Math.min(11, w * 0.7, h / 5)) : 0;
  const horizontal = canHorizontal && (!canVertical || fontSizeHName >= fontSizeVName);
  const vertical = !horizontal && canVertical;
  // Vertical labels add the size too (the PDF export does), but only when it fits alongside the
  // name without forcing an ellipsis — an ellipsis cutting into "40 × 1000" would misread as a
  // shorter, wrong size.
  const verticalText = monoTextFits(`${name}  ${dims}`, MIN_FONT_SIZE, h - 6) ? `${name}  ${dims}` : name;
  const fontSizeVertical = fitMonoFontSize(verticalText, h - 6, Math.min(11, w * 0.7, h / 5));
  const grain = effectiveGrain(def.grain, pp.rotated);
  const textColor = labelColorOn(def.color, sheetColor, highlight ? 1 : 0xcc / 0xff);

  return (
    <Group
      name={`piece-${pp.definitionId}-${pp.instanceIndex}`}
      onPointerClick={() => onSelect(isSelected ? null : pp.definitionId)}
      onPointerEnter={(e: KonvaEventObject<PointerEvent>) => { if (isHover(e.evt)) onHover(pp.definitionId); }}
      onPointerLeave={() => onHover(null)}
    >
      <Rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill={def.color + (highlight ? 'ff' : 'cc')}
        stroke={highlight ? highlightColor : def.color}
        strokeWidth={highlight ? 2 : 1}
        cornerRadius={2}
        preventDefault={false}
      />
      {grain !== 'none' && <GrainLines grain={grain} x={x} y={y} w={w} h={h} />}
      {horizontal && (
        <Text
          x={x + 3}
          y={twoLines ? y + h / 2 - fontSize - 1 : y + h / 2 - 6}
          width={w - 6}
          text={name}
          fontSize={fontSize}
          fontFamily="IBM Plex Mono, monospace"
          fill={textColor}
          wrap="none"
          ellipsis
          listening={false}
        />
      )}
      {vertical && (
        <Text
          x={x + w / 2 - fontSizeVertical / 2}
          y={y + h - 3}
          width={h - 6}
          text={verticalText}
          fontSize={fontSizeVertical}
          fontFamily="IBM Plex Mono, monospace"
          fill={textColor}
          wrap="none"
          ellipsis
          listening={false}
          rotation={-90}
        />
      )}
      {twoLines && (
        <Text
          x={x + 3}
          y={y + h / 2 + 1}
          width={w - 6}
          text={dims}
          fontSize={fitMonoFontSize(dims, w - 6, Math.min(10, w / 5, h / 2))}
          fontFamily="IBM Plex Mono, monospace"
          fill={textColor}
          wrap="none"
          ellipsis
          listening={false}
        />
      )}
      <EdgeBandingOverlay banding={mapEdgeBandingForRotation(def.edgeBanding, pp.rotated)} x={x} y={y} w={w} h={h} color={bandingColor} />
    </Group>
  );
});

function GrainLines({ grain, x, y, w, h }: { grain: 'horizontal' | 'vertical'; x: number; y: number; w: number; h: number }) {
  const fractions = [0.2, 0.8];
  return (
    <>
      {fractions.map(f => grain === 'horizontal'
        ? <Line key={f} points={[x + 2, y + h * f, x + w - 2, y + h * f]} stroke="white" strokeWidth={1} opacity={0.35} listening={false} />
        : <Line key={f} points={[x + w * f, y + 2, x + w * f, y + h - 2]} stroke="white" strokeWidth={1} opacity={0.35} listening={false} />)}
    </>
  );
}

function EdgeBandingOverlay({ banding, x, y, w, h, color }: { banding: { top: boolean; right: boolean; bottom: boolean; left: boolean }; x: number; y: number; w: number; h: number; color: string }) {
  return (
    <>
      {banding.top && <Line points={[x, y, x + w, y]} stroke={color} strokeWidth={3} listening={false} />}
      {banding.bottom && <Line points={[x, y + h, x + w, y + h]} stroke={color} strokeWidth={3} listening={false} />}
      {banding.left && <Line points={[x, y, x, y + h]} stroke={color} strokeWidth={3} listening={false} />}
      {banding.right && <Line points={[x + w, y, x + w, y + h]} stroke={color} strokeWidth={3} listening={false} />}
    </>
  );
}

function RulerBottom({ sheetWidth, canvasH, scale, color, unit }: { unit: 'mm' | 'inch'; sheetWidth: number; canvasH: number; scale: number; color: string }) {
  const tickInterval = gridIntervalMm(sheetWidth, unit);
  const ticks: number[] = [];
  for (let i = 0; i * tickInterval <= sheetWidth; i++) ticks.push(i * tickInterval);
  // On a narrow canvas (phones) the labels of neighbouring ticks overlapped; label only every
  // n-th tick so labels stay at least ~34 px apart. Tick marks themselves are all kept.
  const labelEvery = Math.max(1, Math.ceil(34 / (tickInterval * scale)));

  return (
    <>
      {ticks.map((mm, i) => (
        <Group key={mm}>
          <Line
            points={[mm * scale, canvasH + 2, mm * scale, canvasH + 9]}
            stroke={color}
            strokeWidth={1}
            listening={false}
          />
          {i % labelEvery === 0 && <Text
            x={mm * scale - 15}
            y={canvasH + 9}
            width={30}
            text={unit === 'inch' ? `${Math.round(mm / 25.4)}"` : `${mm}`}
            fontFamily="IBM Plex Mono, monospace"
            fontSize={9}
            fill={color}
            align="center"
            listening={false}
          />}
        </Group>
      ))}
    </>
  );
}
