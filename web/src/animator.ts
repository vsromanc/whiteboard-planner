// Animates each drawing step the way a person draws at a whiteboard:
// existing shapes slide to their new places, then each new shape is traced
// with a pen, its label is written left to right, and arrows are pulled from
// one box to the other. Only one thing is drawn at a time.

import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, NormalizedZoomValue } from "@excalidraw/excalidraw/types";
import type {
  ExcalidrawElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
} from "@excalidraw/excalidraw/element/types";
import type { Point, Rect } from "../../src/shared/types.js";
import { isClaude } from "./scene.js";

export const MIN_READABLE_ZOOM = 0.78;

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const rand = (): number => Math.floor(Math.random() * 2 ** 31);
const jitter = (n: number): number => (Math.random() - 0.5) * 2 * n;

function bump<T extends ExcalidrawElement>(el: T, changes: Record<string, unknown>): T {
  return { ...el, ...changes, version: (el.version || 1) + 1, versionNonce: rand(), updated: Date.now() };
}

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);

function hasPoints(el: ExcalidrawElement): el is ExcalidrawLinearElement | ExcalidrawFreeDrawElement {
  return el.type === "arrow" || el.type === "line" || el.type === "freedraw";
}

function isTextEl(el: ExcalidrawElement): el is ExcalidrawTextElement {
  return el.type === "text";
}

function geomKey(el: ExcalidrawElement): string {
  return JSON.stringify([
    el.x,
    el.y,
    el.width,
    el.height,
    hasPoints(el) ? el.points : undefined,
    isTextEl(el) ? el.text : undefined,
    el.strokeColor,
    el.strokeWidth,
    el.strokeStyle,
    el.backgroundColor,
    el.type,
  ]);
}

// A hand-drawn pen path around a shape, relative to the shape's x/y.
function tracePath(el: ExcalidrawElement): Point[] {
  const { width: w, height: h } = el;
  const pts: Point[] = [];
  const add = (x: number, y: number): void => { pts.push([x + jitter(0.7), y + jitter(0.7)]); };
  if (el.type === "ellipse") {
    const cx = w / 2;
    const cy = h / 2;
    const start = -Math.PI * 0.75;
    const sweep = Math.PI * 2 + 0.25;
    const n = 64;
    for (let i = 0; i <= n; i++) {
      const a = start + (sweep * i) / n;
      const wob = 1 + 0.02 * Math.sin(i / 5);
      add(cx + Math.cos(a) * (w / 2) * wob, cy + Math.sin(a) * (h / 2) * wob);
    }
    return pts;
  }
  const corners: Point[] =
    el.type === "diamond"
      ? [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2], [w / 2, 0]]
      : [[0, 0], [w, 0], [w, h], [0, h], [0, 0]];
  const c: Point[] = corners.map(([x, y]) => [x + jitter(2.5), y + jitter(2.5)]);
  // Overshoot a little past the start, like a quick marker stroke.
  const [ax, ay] = c[0];
  const [bx, by] = c[1];
  c.push([ax + (bx - ax) * 0.08, ay + (by - ay) * 0.08]);
  for (let s = 0; s < c.length - 1; s++) {
    const [x1, y1] = c[s];
    const [x2, y2] = c[s + 1];
    const steps = Math.max(6, Math.round(Math.hypot(x2 - x1, y2 - y1) / 12));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      add(lerp(x1, x2, t), lerp(y1, y2, t));
    }
  }
  add(...c[c.length - 1]);
  return pts;
}

function bbox(points: readonly Point[]): { w: number; h: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

// Point at distance fraction t along a polyline.
function along(points: readonly (readonly [number, number])[], t: number): Point[] {
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segs.push(d);
    total += d;
  }
  let target = total * t;
  const out: Point[] = [[points[0][0], points[0][1]]];
  for (let i = 1; i < points.length; i++) {
    if (target >= segs[i - 1]) { out.push([points[i][0], points[i][1]]); target -= segs[i - 1]; continue; }
    const f = segs[i - 1] ? target / segs[i - 1] : 0;
    out.push([lerp(points[i - 1][0], points[i][0], f), lerp(points[i - 1][1], points[i][1], f)]);
    break;
  }
  if (out.length === 1) out.push([points[0][0], points[0][1]]);
  return out;
}

export interface PenPosition {
  x: number;
  y: number;
}

export interface AnimatorOptions {
  onPen?: (pos: PenPosition | null) => void;
  onBusy?: (busy: boolean) => void;
}

export class Animator {
  api: ExcalidrawImperativeAPI;
  onPen: (pos: PenPosition | null) => void;
  onBusy: (busy: boolean) => void;
  rendered: Map<string, ExcalidrawElement>;
  order: string[];
  live: Map<string, ExcalidrawElement>;
  speed: number;
  busy: boolean;
  aborted: boolean;
  _waiters: Set<() => void>;
  _cancelCamera: (() => void) | null;

  constructor(api: ExcalidrawImperativeAPI, { onPen, onBusy }: AnimatorOptions) {
    this.api = api;
    this.onPen = onPen || (() => {});
    this.onBusy = onBusy || (() => {});
    this.rendered = new Map();
    this.order = [];
    this.live = new Map();
    this.speed = 1;
    this.busy = false;
    this.aborted = false;
    this._waiters = new Set();
    this._cancelCamera = null;
  }

  abort(): void {
    this.aborted = true;
    for (const w of this._waiters) w();
    this._waiters.clear();
  }

  // ---- low level ---------------------------------------------------------

  commit(): void {
    const others = this.api.getSceneElementsIncludingDeleted().filter((e) => !isClaude(e));
    const mine: ExcalidrawElement[] = [];
    for (const id of this.order) {
      const el = this.live.get(id);
      if (el) mine.push(el);
      const trace = this.live.get(`${id}:trace`);
      if (trace) mine.push(trace);
    }
    this.api.updateScene({ elements: [...mine, ...others], captureUpdate: CaptureUpdateAction.NEVER });
  }

  animate(ms: number, fn: (t: number) => void): Promise<void> {
    const duration = ms / this.speed;
    if (this.aborted || document.hidden || duration < 1) { fn(1); this.commit(); return Promise.resolve(); }
    return new Promise((resolve) => {
      const t0 = performance.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (): void => {
        clearTimeout(timer);
        this._waiters.delete(cancel);
        resolve();
      };
      const cancel = (): void => {
        fn(1);
        this.commit();
        done();
      };
      this._waiters.add(cancel);
      const tick = (): void => {
        if (this.aborted) { cancel(); return; }
        const t = Math.min(1, (performance.now() - t0) / duration);
        fn(t);
        this.commit();
        if (t < 1) timer = setTimeout(tick, 16);
        else done();
      };
      tick();
    });
  }

  pen(el: ExcalidrawElement, x?: number | null, y?: number | null): void {
    if (x == null || y == null) { this.onPen(null); return; }
    const s = this.api.getAppState();
    const z = s.zoom.value;
    this.onPen({ x: (el.x + x + s.scrollX) * z + s.offsetLeft, y: (el.y + y + s.scrollY) * z + s.offsetTop });
  }

  pause(ms: number): Promise<void> {
    if (this.aborted || document.hidden) return Promise.resolve();
    const wait = ms / this.speed;
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (): void => {
        clearTimeout(timer);
        this._waiters.delete(finish);
        resolve();
      };
      this._waiters.add(finish);
      timer = setTimeout(finish, wait);
    });
  }

  // ---- public ------------------------------------------------------------

  // Show elements immediately (page load or reconnect).
  instant(finalEls: readonly ExcalidrawElement[]): void {
    this.rendered = new Map(finalEls.map((e) => [e.id, e]));
    this.order = finalEls.map((e) => e.id);
    this.live = new Map(this.rendered);
    this.commit();
  }

  async step(finalEls: readonly ExcalidrawElement[], activeBounds?: Rect | null): Promise<void> {
    this.aborted = false;
    this.busy = true;
    this.onBusy(true);
    try {
      await this._step(finalEls, activeBounds);
      if (this.aborted) this.instant(finalEls);
    } finally {
      this.busy = false;
      this.onBusy(false);
      this.onPen(null);
    }
  }

  async _step(finalEls: readonly ExcalidrawElement[], activeBounds?: Rect | null): Promise<void> {
    const prev = this.rendered;
    const finalById = new Map(finalEls.map((e) => [e.id, e]));
    const removed = [...prev.keys()].filter((id) => !finalById.has(id));
    const kept = finalEls.filter((e) => prev.has(e.id));
    const added = finalEls.filter((e) => !prev.has(e.id));

    // Phase A: erase and slide. New things are not visible yet.
    this.order = [...new Set([...finalEls.map((e) => e.id), ...removed])];
    const moving = kept.filter((e) => geomKey(e) !== geomKey(prev.get(e.id)!));
    const retype = moving.filter((e): e is ExcalidrawTextElement => {
      const p = prev.get(e.id);
      return isTextEl(e) && Boolean(p && isTextEl(p) && e.text !== p.text);
    });
    if (moving.length || removed.length) {
      let maxDist = 0;
      for (const e of moving) {
        const p = prev.get(e.id)!;
        maxDist = Math.max(maxDist, Math.hypot(e.x - p.x, e.y - p.y));
      }
      const phaseADuration = removed.length > 0
        ? 320
        : maxDist < 2
          ? 120
          : Math.round(Math.min(340, Math.max(160, maxDist * 1.1)));
      await this.animate(phaseADuration, (raw) => {
        const t = ease(raw);
        for (const e of moving) {
          const p = prev.get(e.id)!;
          const changes: Record<string, unknown> = {
            x: lerp(p.x, e.x, t), y: lerp(p.y, e.y, t),
            width: lerp(p.width, e.width, t), height: lerp(p.height, e.height, t),
            strokeColor: e.strokeColor, strokeWidth: e.strokeWidth,
          };
          if (hasPoints(e) && hasPoints(p) && e.points.length === p.points.length) {
            changes.points = e.points.map((pt, i) => [lerp(p.points[i][0], pt[0], t), lerp(p.points[i][1], pt[1], t)]);
          } else if (hasPoints(e)) changes.points = e.points;
          if (isTextEl(e) && isTextEl(p)) changes.text = p.text; // retyped below
          const base = isTextEl(p) ? { ...e, text: p.text, originalText: p.originalText } : e;
          this.live.set(e.id, bump(base, changes));
        }
        for (const id of removed) {
          const p = prev.get(id)!;
          this.live.set(id, bump(p, { opacity: (1 - t) * (p.opacity ?? 100) }));
        }
      });
      for (const id of removed) this.live.delete(id);
      for (const e of moving) if (!retype.some((r) => r.id === e.id)) this.live.set(e.id, e);
    }
    this.order = finalEls.map((e) => e.id);
    for (const e of kept) if (!retype.some((r) => r.id === e.id)) this.live.set(e.id, e);

    // Labels that changed are crossed out and rewritten.
    for (const e of retype) {
      const p = prev.get(e.id);
      if (p && isTextEl(p)) {
        await this.animate(250, (t) => {
          this.live.set(e.id, bump(e, { text: p.text, originalText: p.text, opacity: (1 - t) * 100 }));
        });
      }
      await this.writeText(e);
    }

    const highlighted = moving.filter(
      (e) => e.strokeColor === "#e8590c" && prev.get(e.id)?.strokeColor !== "#e8590c",
    );
    const reshaped = removed.length || moving.some((e) => {
      const p = prev.get(e.id)!;
      return p.x !== e.x || p.y !== e.y || p.width !== e.width || p.height !== e.height;
    });
    if (!added.length) {
      this.rendered = finalById;
      if (reshaped) {
        await this.ensureVisible(finalEls, moving, activeBounds);
      } else if (highlighted.length > 0) {
        const s = this.api.getAppState();
        const z = s.zoom.value || 1;
        const offScreen = highlighted.some((e) => {
          const sx1 = (e.x + s.scrollX) * z;
          const sy1 = (e.y + s.scrollY) * z;
          const sx2 = (e.x + e.width + s.scrollX) * z;
          const sy2 = (e.y + e.height + s.scrollY) * z;
          return sx1 < 40 || sy1 < 40 || sx2 > s.width - 40 || sy2 > s.height - 40;
        });
        if (offScreen) await this.ensureVisible(finalEls, highlighted, activeBounds);
      }
      return;
    }

    await this.ensureVisible(finalEls, added, activeBounds);

    // Phase B: draw new things one at a time.
    const addedIds = new Set(added.map((e) => e.id));
    for (const e of added) {
      const wb = e.customData?.wb as string | undefined;
      if (wb === "drawing" || wb === "drawingTitle") {
        const targetOp = e.opacity ?? 100;
        await this.animate(180, (t) => {
          this.live.set(e.id, bump(e, { opacity: targetOp * t }));
        });
        this.live.set(e.id, e);
        this.commit();
        continue;
      }
      if (isTextEl(e) && e.containerId && addedIds.has(e.containerId)) continue; // written with its container
      if (SHAPES.has(e.type)) {
        await this.traceShape(e);
        const label = added.find((t): t is ExcalidrawTextElement => isTextEl(t) && t.containerId === e.id);
        if (label) await this.writeText(label);
      } else if (hasPoints(e)) {
        await this.drawArrow(e);
        const label = added.find((t): t is ExcalidrawTextElement => isTextEl(t) && t.containerId === e.id);
        if (label) await this.writeText(label);
      } else if (isTextEl(e)) {
        await this.writeText(e);
      } else {
        this.live.set(e.id, e);
        this.commit();
      }
      await this.pause(140);
    }
    this.rendered = finalById;
    this.live = new Map(finalById);
    this.commit();
  }

  async traceShape(el: ExcalidrawElement): Promise<void> {
    const pts = tracePath(el);
    const big = el.width * el.height > 120000;
    const traceId = `${el.id}:trace`;
    const baseObj: Record<string, unknown> = {
      ...el,
      id: traceId,
      type: "freedraw",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeStyle: "solid",
      strokeWidth: Math.min(2, el.strokeWidth),
      roundness: null,
      boundElements: null,
      pressures: [],
      simulatePressure: true,
      lastCommittedPoint: null,
      customData: undefined,
    };
    delete baseObj.label;
    const base = baseObj as unknown as ExcalidrawFreeDrawElement;
    await this.animate(big ? 800 : 600, (raw) => {
      const t = ease(raw);
      const k = Math.max(2, Math.ceil(pts.length * t));
      const shown = pts.slice(0, k);
      const { w, h } = bbox(shown);
      this.live.set(traceId, bump(base, { points: shown, width: w, height: h }));
      this.pen(el, ...shown[shown.length - 1]);
    });
    // Ink settles: the traced line turns into the real shape.
    const target = el.opacity ?? 100;
    await this.animate(220, (t) => {
      this.live.set(el.id, bump(el, { opacity: target * t }));
      const tr = this.live.get(traceId);
      if (tr) this.live.set(traceId, bump(tr, { opacity: 100 * (1 - t) }));
    });
    this.live.delete(traceId);
    this.live.set(el.id, el);
    this.commit();
  }

  async drawArrow(el: ExcalidrawLinearElement | ExcalidrawFreeDrawElement): Promise<void> {
    const pts = el.points;
    const growing = bump(el, { endArrowhead: null, startBinding: null, endBinding: null });
    await this.animate(Math.max(350, Math.min(800, Math.hypot(el.width, el.height) * 1.6)), (raw) => {
      const t = ease(raw);
      const shown = along(pts, t);
      this.live.set(el.id, bump(growing, { points: shown }));
      this.pen(el, ...shown[shown.length - 1]);
    });
    if (el.type === "arrow" && el.endArrowhead) {
      this.live.set(el.id, el);
      this.commit();
      await this.pause(120);
    }
    this.live.set(el.id, el);
    this.commit();
  }

  async writeText(el: ExcalidrawTextElement): Promise<void> {
    const full = el.text;
    const chars = [...full];
    const perChar = 55;
    const ms = Math.min(2200, chars.length * perChar);
    const lines = full.split("\n");
    await this.animate(ms, (t) => {
      const k = Math.round(chars.length * t);
      const shown = chars.slice(0, k).join("");
      this.live.set(el.id, bump(el, { text: shown, originalText: shown, textAlign: "left" }));
      // Pen follows the end of the current line.
      const shownLines = shown.split("\n");
      const li = shownLines.length - 1;
      const lineFrac = lines[li] ? shownLines[li].length / lines[li].length : 0;
      const lineH = el.height / lines.length;
      this.pen(el, el.width * lineFrac, lineH * (li + 0.8));
    });
    this.live.set(el.id, el);
    this.commit();
  }

  // Smoothly pan/zoom the camera to frame an arbitrary scene-coordinate rectangle.
  focusBounds(
    bounds: Rect,
    {
      pad = 36,
      topPad = 76,
      bottomPad = 48,
      minZoom = MIN_READABLE_ZOOM,
      maxZoom = 1,
      fixedZoom,
      anchor = "center",
      durationMs = 420,
    }: {
      pad?: number;
      topPad?: number;
      bottomPad?: number;
      minZoom?: number;
      maxZoom?: number;
      fixedZoom?: number;
      anchor?: "center" | "start";
      durationMs?: number;
    } = {},
  ): Promise<void> {
    this._cancelCamera?.();
    const s = this.api.getAppState();
    if (!s.width || !s.height) return Promise.resolve();
    const minX = bounds.x - pad;
    const minY = bounds.y - topPad;
    const maxX = bounds.x + bounds.w + pad;
    const maxY = bounds.y + bounds.h + bottomPad;
    const fit = Math.min(s.width / Math.max(1, maxX - minX), s.height / Math.max(1, maxY - minY));
    const z1 =
      fixedZoom !== undefined && Number.isFinite(fixedZoom)
        ? Math.max(0.2, Math.min(2, fixedZoom))
        : Math.max(minZoom, Math.min(maxZoom, fit));
    let cx = (minX + maxX) / 2;
    let cy = (minY + maxY) / 2;
    if (anchor === "start" && fixedZoom === undefined) {
      const hw = s.width / (2 * z1);
      const hh = s.height / (2 * z1);
      if (maxX - minX > 2 * hw) cx = minX + hw;
      if (maxY - minY > 2 * hh) cy = minY + hh;
    }
    const sx1 = s.width / (2 * z1) - cx;
    const sy1 = s.height / (2 * z1) - cy;
    const sx0 = s.scrollX;
    const sy0 = s.scrollY;
    const z0 = s.zoom.value;
    const offX = (cx + sx0) * z0 - s.width / 2;
    const offY = (cy + sy0) * z0 - s.height / 2;
    if (Math.hypot(offX, offY) < 20 && Math.abs(z1 - z0) < 0.03) return Promise.resolve();
    if (document.hidden || durationMs < 1) {
      this.api.updateScene({
        appState: { scrollX: sx1, scrollY: sy1, zoom: { value: z1 as NormalizedZoomValue } },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const t0 = performance.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let doneFlag = false;
      const finish = (): void => {
        if (doneFlag) return;
        doneFlag = true;
        clearTimeout(timer);
        if (this._cancelCamera === finish) this._cancelCamera = null;
        resolve();
      };
      this._cancelCamera = finish;
      const tick = (): void => {
        if (doneFlag) return;
        const raw = Math.min(1, (performance.now() - t0) / durationMs);
        const t = ease(raw);
        this.api.updateScene({
          appState: { scrollX: lerp(sx0, sx1, t), scrollY: lerp(sy0, sy1, t), zoom: { value: lerp(z0, z1, t) as NormalizedZoomValue } },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        if (raw < 1) timer = setTimeout(tick, 16);
        else finish();
      };
      tick();
    });
  }

  // Step back from the board: keep the drawing (Claude's and the user's) in
  // view. If it fits at a readable size, show all of it, centred. If it has
  // grown too big for that, stay at a readable zoom and pan to what was just
  // drawn, the way you walk along a long whiteboard instead of squinting at
  // it from across the room.
  async ensureVisible(els: readonly ExcalidrawElement[], focus?: readonly ExcalidrawElement[], activeBounds?: Rect | null): Promise<void> {
    const MIN_ZOOM = MIN_READABLE_ZOOM;
    const box = (list: readonly ExcalidrawElement[]): { minX: number; minY: number; maxX: number; maxY: number } | null => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const e of list) {
        if (![e.x, e.y, e.width, e.height].every(Number.isFinite)) continue;
        minX = Math.min(minX, e.x, e.x + e.width); maxX = Math.max(maxX, e.x, e.x + e.width);
        minY = Math.min(minY, e.y, e.y + e.height); maxY = Math.max(maxY, e.y, e.y + e.height);
      }
      return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
    };
    const all = activeBounds
      ? { minX: activeBounds.x - 28, minY: activeBounds.y - 76, maxX: activeBounds.x + activeBounds.w + 28, maxY: activeBounds.y + activeBounds.h + 48 }
      : (() => {
          const b = box([...els, ...this.api.getSceneElements().filter((e) => !isClaude(e))]);
          if (!b) return null;
          return { minX: b.minX - 44, minY: b.minY - 76, maxX: b.maxX + 44, maxY: b.maxY + 48 };
        })();
    if (!all) return;
    const s = this.api.getAppState();
    const z0 = s.zoom.value;
    const fit = Math.min(s.width / (all.maxX - all.minX), s.height / (all.maxY - all.minY));
    let z1 = Math.min(1, fit);
    let cx = (all.minX + all.maxX) / 2;
    let cy = (all.minY + all.maxY) / 2;
    if (z1 < MIN_ZOOM) {
      z1 = MIN_ZOOM;
      const f = focus?.length ? box(focus) : null;
      if (f) { cx = (f.minX + f.maxX) / 2; cy = (f.minY + f.maxY) / 2; }
      // Don't pan past the edges of the drawing.
      const hw = s.width / (2 * z1);
      const hh = s.height / (2 * z1);
      const clamp = (v: number, a: number, b: number): number => (a > b ? (a + b) / 2 : Math.max(a, Math.min(b, v)));
      cx = clamp(cx, all.minX + hw, all.maxX - hw);
      cy = clamp(cy, all.minY + hh, all.maxY - hh);
    }
    const sx1 = s.width / (2 * z1) - cx;
    const sy1 = s.height / (2 * z1) - cy;
    const sx0 = s.scrollX;
    const sy0 = s.scrollY;
    // Where that point is now, in screen pixels, versus the view's centre.
    const offX = (cx + sx0) * z0 - s.width / 2;
    const offY = (cy + sy0) * z0 - s.height / 2;
    if (Math.hypot(offX, offY) < 40 && Math.abs(z1 - z0) < 0.04) return;
    await this.animate(550, (raw) => {
      const t = ease(raw);
      this.api.updateScene({
        appState: { scrollX: lerp(sx0, sx1, t), scrollY: lerp(sy0, sy1, t), zoom: { value: lerp(z0, z1, t) as NormalizedZoomValue } },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    });
  }
}
