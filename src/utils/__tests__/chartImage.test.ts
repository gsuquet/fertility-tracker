import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en as enDict } from '../../ui/i18n/en';
import { fr as frDict } from '../../ui/i18n/fr';
import { makeObservation } from '../../test/factories';
import type { Cycle } from '../../types/crms';
import type { ChartImageLayout, ChartImageText, DrawOp } from '../chartImage';
import {
  CELL_H,
  chartImageUrl,
  IMAGE_COLORS,
  IMAGE_SCALE,
  IMAGE_WIDTH,
  MAX_CANVAS_PIXELS,
  PDF_JPEG_QUALITY,
  saveChartFile,
  imageScale,
  layoutChartImage,
  paintChartImage,
} from '../chartImage';
import { getTodayStr } from '../dateUtils';
import { selectPrintCycles } from '../printCycles';

const en: ChartImageText = { locale: enDict.locale, ...enDict.chartFile };
const fr: ChartImageText = { locale: frDict.locale, ...frDict.chartFile };

const cycle: Cycle = {
  id: 'c1',
  startDate: '2026-09-01',
  observations: [
    makeObservation({ date: '2026-09-01', cycleDay: 1, stamp: 'RED', codeString: 'H' }),
    makeObservation({ date: '2026-09-02', cycleDay: 2, stamp: 'DARK_GREEN', codeString: '' }),
    makeObservation({ date: '2026-09-03', cycleDay: 3, stamp: 'YELLOW', codeString: '6C X1' }),
    makeObservation({
      date: '2026-09-04',
      cycleDay: 4,
      stamp: 'WHITE_BABY',
      codeString: '10KL AD AP',
      isPeakDay: true,
      intercourse: true,
    }),
    makeObservation({
      date: '2026-09-05',
      cycleDay: 5,
      stamp: 'LIGHT_GREEN_BABY_1',
      codeString: '0AD',
    }),
    makeObservation({
      date: '2026-09-06',
      cycleDay: 6,
      stamp: 'DARK_GREEN',
      stretch: '0',
      codeString: '0AD',
    }),
  ],
};

const measure = (text: string) => text.length * 7;
const layout = (cycles: Cycle[], t = en) =>
  layoutChartImage(selectPrintCycles(cycles, ['all'], '2026-10-01'), t, '10/1/2026', measure);
const texts = (l: ChartImageLayout) => l.ops.flatMap(op => (op.kind === 'text' ? [op.text] : []));
const ofKind = <K extends DrawOp['kind']>(l: ChartImageLayout, kind: K) =>
  l.ops.filter((op): op is Extract<DrawOp, { kind: K }> => op.kind === kind);

describe('layoutChartImage', () => {
  it('has the title, the export date, the cycle line and the legend of the print', () => {
    const image = layout([cycle]);
    expect(image.width).toBe(IMAGE_WIDTH);
    expect(IMAGE_WIDTH).toBe(24 * 2 + 35 * 44);
    expect(texts(image)).toEqual(
      expect.arrayContaining([
        en.printExport.title,
        en.printExport.subtitle,
        expect.stringContaining('10/1/2026'),
        `${en.chartStrip.cycleBadge} 1`,
        'Sep 1 – Sep 6 · 6 days',
        'P Day 4 (not confirmed)',
        en.chartStrip.legendTitle,
        en.chartStrip.legendMenses,
        en.chartStrip.legendDry,
        en.chartStrip.legendFertile,
        en.chartStrip.legendPostPeak,
        en.chartStrip.legendPeakDay,
        en.labels.intercourse,
      ])
    );
  });

  it('draws 35 cells with the day and the date, and a stamp and a code for each observation', () => {
    const image = layout([cycle]);
    const cells = ofKind(image, 'rect').filter(r => r.w === 44);
    expect(cells).toHaveLength(35);
    const all = texts(image);
    expect(all).toContain('35');
    expect(all).toContain('10-05');
    // No spaces and no AP mark in the codes; an empty day shows ---
    expect(all).toEqual(expect.arrayContaining(['H', '---', '6CX1', '10KLAD', '0AD']));
  });

  it('draws each stamp in the color of the light theme', () => {
    const stamps = ofKind(layout([cycle]), 'rect').filter(r => r.w === 28);
    expect(stamps.map(s => s.fill)).toEqual([
      IMAGE_COLORS.red,
      undefined,
      IMAGE_COLORS.yellow,
      IMAGE_COLORS.white,
      IMAGE_COLORS.lightGreen,
      IMAGE_COLORS.darkGreen,
    ]);
    // A day without a code has a dashed empty square, as on the chart
    expect(stamps[1]).toMatchObject({ stroke: IMAGE_COLORS.empty, dashed: true });
    expect(stamps[3]).toMatchObject({ stroke: IMAGE_COLORS.whiteBorder });
  });

  it('draws the baby, the post-peak number and the P and I marks', () => {
    const image = layout([cycle]);
    // The white and the light green day stamps, and their two legend samples
    expect(ofKind(image, 'baby')).toHaveLength(4);
    expect(texts(image).filter(text => text === '1')).toHaveLength(3);
    const circles = ofKind(image, 'circle').map(c => c.fill);
    // The day marks and the two legend marks
    expect(circles.filter(fill => fill === IMAGE_COLORS.peak)).toHaveLength(2);
    expect(circles.filter(fill => fill === IMAGE_COLORS.ink)).toHaveLength(2);
  });

  it('draws one empty cycle that starts today without cycles, and no Peak Day', () => {
    const image = layout([]);
    const all = texts(image);
    expect(all).toContain('Oct 1 – Oct 1 · 0 days');
    expect(all.some(text => text.startsWith('P Day'))).toBe(false);
    expect(ofKind(image, 'rect').filter(r => r.w === 28)).toHaveLength(0);
  });

  it('adds a row for a long cycle and a cycle line for each cycle', () => {
    const long: Cycle = {
      id: 'c2',
      startDate: '2026-10-01',
      observations: [makeObservation({ date: '2026-11-06', cycleDay: 37 })],
    };
    const one = layout([cycle]);
    const two = layout([long, cycle]);
    expect(ofKind(two, 'rect').filter(r => r.w === 44)).toHaveLength(35 * 3);
    expect(texts(two)).toContain(`${en.chartStrip.cycleBadge} 2`);
    expect(two.height).toBeGreaterThan(one.height + 2 * CELL_H);
    // A PDF page can end under the grid of each cycle: one row, then the two rows of the long cycle
    const [first, second] = two.pageBreaks as [number, number];
    expect(two.pageBreaks).toHaveLength(2);
    expect(second - first).toBe(20 + 26 + 2 * CELL_H);
    expect(one.pageBreaks).toEqual([first]);
    // The break is under the bottom line of the grid, which the canvas draws half a pixel lower
    const cells = ofKind(one, 'rect').filter(r => r.w === 44 && r.radius === 0);
    const gridBottom = Math.max(...cells.map(r => r.y + r.h));
    expect(first).toBe(gridBottom + 10);
  });

  it('puts the legend on more lines when the labels are long', () => {
    const narrow = layoutChartImage(
      selectPrintCycles([cycle], ['all'], '2026-10-01'),
      en,
      '10/1/2026',
      text => text.length * 60
    );
    const labelY = (label: string) =>
      ofKind(narrow, 'text').find(op => op.text === label)?.y as number;
    expect(labelY(en.chartStrip.legendDry)).toBeGreaterThan(labelY(en.chartStrip.legendMenses));
  });

  it('uses the language of the interface', () => {
    const all = texts(layout([cycle], fr));
    expect(all).toContain(fr.printExport.title);
    expect(all).toContain('01/09');
    expect(all).toContain(fr.chartStrip.legendTitle);
  });
});

describe('layoutChartImage pain and notes', () => {
  const withNotes = (notes: string): Cycle => ({
    ...cycle,
    observations: cycle.observations.map((o, i) =>
      i === 3 ? { ...o, symptoms: ['RAP', 'AP'], notes } : o
    ),
  });

  it('writes the pain of a day under its code, and explains it in the legend', () => {
    const image = layout([withNotes('')]);
    const pain = ofKind(image, 'text').find(op => op.text === 'RAP AP');
    const code = ofKind(image, 'text').find(op => op.text === '10KLAD');
    expect(pain?.x).toBe(code?.x);
    expect(pain?.y).toBeGreaterThan(code?.y as number);
    expect(texts(image)).toContain(en.chartStrip.legendPain);
    expect(texts(image)).not.toContain(en.chartStrip.notes);
  });

  it('lists the notes under the cycle, on lines that fit the page', () => {
    const long = `Tired,\n${'headache '.repeat(60)}${'x'.repeat(400)}`;
    const image = layout([withNotes(long)]);
    const all = texts(image);
    const first = all.findIndex(text => text.startsWith('Day 4 · Sep 4: Tired, headache'));
    expect(all[first - 1]).toBe(en.chartStrip.notes);
    const lines = all.slice(first, all.indexOf(en.chartStrip.legendTitle));
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(IMAGE_WIDTH - 48);
    expect(lines.join('').replace(/\s/g, '')).toBe(`Day4·Sep4:${long}`.replace(/\s/g, ''));
    // A PDF page can end after each line of the notes
    expect(image.pageBreaks).toHaveLength(1 + lines.length);
    expect(image.pageBreaks).toEqual([...image.pageBreaks].sort((a, b) => a - b));
    expect(image.height).toBeGreaterThan(image.pageBreaks.at(-1) as number);
  });

  it('says when the Peak Day is not confirmed yet', () => {
    const open = { ...cycle, observations: cycle.observations.slice(0, 5) };
    const confirmed = {
      ...cycle,
      observations: [
        ...cycle.observations,
        makeObservation({ date: '2026-09-07', cycleDay: 7, stretch: '0', codeString: '0AD' }),
      ].map(o => ({ ...o, stretch: '0' as const })),
    };
    expect(texts(layout([open]))).toContain('P Day 4 (not confirmed)');
    expect(texts(layout([confirmed]))).toContain('P Day 4');
  });
});

describe('IMAGE_COLORS', () => {
  it('has the light theme values of the tokens', () => {
    const css = readFileSync(resolve(__dirname, '../../ui/styles/tokens.css'), 'utf8');
    const light = css.slice(css.indexOf(':root {'), css.indexOf(":root[data-theme='dark']"));
    const tokens: Record<string, keyof typeof IMAGE_COLORS> = {
      '--ink': 'text',
      '--muted': 'muted',
      '--line': 'grid',
      '--stamp-red': 'red',
      '--stamp-green': 'darkGreen',
      '--stamp-white': 'white',
      '--stamp-white-edge': 'whiteBorder',
      '--stamp-white-ink': 'whiteText',
      '--stamp-light-green': 'lightGreen',
      '--stamp-light-green-ink': 'lightGreenText',
      '--stamp-yellow': 'yellow',
      '--empty-edge': 'empty',
      '--peak': 'peak',
      '--accent': 'ink',
    };
    for (const [token, key] of Object.entries(tokens)) {
      expect(light, token).toContain(`${token}: ${IMAGE_COLORS[key]};`);
    }
  });
});

/** A canvas context that records the calls */
const fakeContext = () => {
  const calls: string[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push(`${name}(${args.join(',')})`);
    };
  const ctx = {
    calls,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    textAlign: 'left',
    scale: record('scale'),
    fillRect: record('fillRect'),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    arcTo: record('arcTo'),
    closePath: record('closePath'),
    fill: record('fill'),
    stroke: record('stroke'),
    setLineDash: record('setLineDash'),
    fillText: record('fillText'),
    arc: record('arc'),
    ellipse: record('ellipse'),
    measureText: (text: string) => ({ width: text.length * 7 }),
  };
  return ctx;
};

describe('paintChartImage', () => {
  it('scales the canvas, paints the paper and draws each step', () => {
    const ctx = fakeContext();
    const image: ChartImageLayout = {
      width: 100,
      height: 50,
      pageBreaks: [],
      ops: [
        { kind: 'rect', x: 0, y: 0, w: 10, h: 10, radius: 2, fill: '#111' },
        { kind: 'rect', x: 0, y: 0, w: 10, h: 10, radius: 2, stroke: '#222', dashed: true },
        { kind: 'rect', x: 0, y: 0, w: 10, h: 10, radius: 0, stroke: '#333' },
        { kind: 'text', x: 5, y: 5, text: 'Hi', font: '12px a', color: '#444', align: 'center' },
        {
          kind: 'text',
          x: 5,
          y: 5,
          text: '10KLAD',
          font: '12px a',
          color: '#444',
          align: 'center',
          maxWidth: 40,
        },
        { kind: 'circle', x: 5, y: 5, r: 3, fill: '#555' },
        { kind: 'baby', x: 0, y: 0, size: 20, color: '#666' },
      ],
    };
    paintChartImage(ctx as unknown as CanvasRenderingContext2D, image, 2);
    expect(ctx.calls[0]).toBe('scale(2,2)');
    expect(ctx.calls[1]).toBe('fillRect(0,0,100,50)');
    expect(ctx.calls).toContain('setLineDash(3,2)');
    expect(ctx.calls).toContain('setLineDash()');
    // No maximum width argument when the step has none
    expect(ctx.calls).toContain('fillText(Hi,5,5)');
    expect(ctx.calls).toContain('fillText(10KLAD,5,5,40)');
    // A grid cell is not inset; a stamp is inset by one pixel
    expect(ctx.calls).toContain('moveTo(0.5,0.5)');
    expect(ctx.calls.filter(call => call.startsWith('arcTo(10.5,0.5,10.5,10.5'))).toHaveLength(1);
    expect(ctx.calls.filter(call => call.startsWith('arcTo(9.5,0.5,9.5,9.5'))).toHaveLength(2);
    expect(ctx.calls.filter(call => call.startsWith('stroke('))).toHaveLength(2);
    expect(ctx.calls.filter(call => call.startsWith('ellipse('))).toHaveLength(1);
    expect(ctx.fillStyle).toBe('#666');
    expect(ctx.textAlign).toBe('center');
  });
});

describe('imageScale', () => {
  it('uses two pixels for each CSS pixel, and less for a very tall image', () => {
    expect(imageScale({ width: IMAGE_WIDTH, height: 1000, ops: [], pageBreaks: [] })).toBe(
      IMAGE_SCALE
    );
    const tall = { width: IMAGE_WIDTH, height: 10_000, ops: [], pageBreaks: [] };
    const scale = imageScale(tall);
    expect(scale).toBeLessThan(IMAGE_SCALE);
    expect(tall.width * scale * tall.height * scale).toBeCloseTo(MAX_CANVAS_PIXELS, -2);
    // Never less than one pixel for each CSS pixel, so the text stays sharp
    expect(imageScale({ width: IMAGE_WIDTH, height: 100_000, ops: [], pageBreaks: [] })).toBe(1);
  });
});

describe('saveChartFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const cycles = () => selectPrintCycles([cycle], ['all'], getTodayStr());
  // The bytes 1, 2 and 3 in base64
  const BYTES = 'AQID';

  /** A 2D canvas that encodes each image as the three bytes, and the canvas sizes it saw */
  const fakeCanvas = (encoded = (type: string) => `data:${type};base64,${BYTES}`) => {
    const ctx = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D
    );
    const encodings: { size: number[]; type: string; quality: unknown }[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
      this: HTMLCanvasElement,
      type = 'image/png',
      quality?: unknown
    ) {
      encodings.push({ size: [this.width, this.height], type, quality });
      return encoded(type);
    });
    return { ctx, encodings };
  };

  /** The downloaded blob and its file name */
  const catchDownload = () => {
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (blob: Blob) => {
        blobs.push(blob);
        return 'blob:chart';
      },
      revokeObjectURL: vi.fn(),
    });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      names.push(this.download);
    });
    return { blobs, names };
  };

  it('downloads a PDF file with the JPEG image of the cycles', async () => {
    const { encodings } = fakeCanvas();
    const { blobs, names } = catchDownload();
    await expect(saveChartFile(cycles(), en, 'cycle-1')).resolves.toBe('downloaded');
    expect(names).toEqual([`fertility-tracker-chart-cycle-1-${getTodayStr()}.pdf`]);
    expect(encodings[0]).toMatchObject({ type: 'image/jpeg', quality: PDF_JPEG_QUALITY });
    expect(encodings[0]?.size[0]).toBe(IMAGE_WIDTH * IMAGE_SCALE);
    const pdf = blobs[0] as Blob;
    expect(pdf.type).toBe('application/pdf');
    const text = new TextDecoder('latin1').decode(await pdf.arrayBuffer());
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    const [width, height] = encodings[0]?.size ?? [];
    expect(text).toContain(`/Width ${width} /Height ${height}`);
    expect(text).toContain(
      '/Filter /DCTDecode /Length 3 >>\nstream\n\u0001\u0002\u0003\nendstream'
    );
  });

  it('makes and downloads the file in the click, with no wait before it', () => {
    fakeCanvas();
    const { names } = catchDownload();
    void saveChartFile(cycles(), en, 'cycle-1');
    expect(names).toHaveLength(1);
  });

  it('ends the PDF pages between two cycles', async () => {
    const { encodings } = fakeCanvas();
    const { blobs } = catchDownload();
    // Eight cycles of one row are taller than one landscape A4 page
    const many = Array.from({ length: 8 }, (_, index) => ({ ...cycle, id: `c${index}` }));
    await saveChartFile(selectPrintCycles(many, ['all'], getTodayStr()), en, 'all-cycles');
    const text = new TextDecoder('latin1').decode(await (blobs[0] as Blob).arrayBuffer());
    expect(text).toContain('/Count 2');
    expect(encodings).toHaveLength(1);
  });

  it('fails when the browser has no 2D canvas', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(saveChartFile(cycles(), en, 'cycle-1')).resolves.toBe('failed');
  });

  it('fails when the browser cannot encode the canvas', async () => {
    // A canvas too large for the browser gives an empty address
    fakeCanvas(() => 'data:,');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    await expect(saveChartFile(cycles(), en, 'cycle-1')).resolves.toBe('failed');
    expect(click).not.toHaveBeenCalled();
  });

  it('gives the PNG image to print, or null when the browser cannot draw it', () => {
    fakeCanvas();
    expect(chartImageUrl(cycles(), en)).toMatch(/^data:image\/png;base64,/);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(chartImageUrl(cycles(), en)).toBeNull();
  });

  it('fails when the browser gives another image format', async () => {
    // A browser without JPEG gives a PNG image
    fakeCanvas(() => `data:image/png;base64,${BYTES}`);
    await expect(saveChartFile(cycles(), en, 'cycle-1')).resolves.toBe('failed');
  });
});
