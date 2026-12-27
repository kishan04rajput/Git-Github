import type { Point, TimelineGeometry } from "./geometry";
import type { TimelineLayout } from "./layout";
import { getStrandColor, MAIN_COLOR, VOID_COLOR } from "./palette";

export interface TimelineScene {
  layout: TimelineLayout;
  geometry: TimelineGeometry;
  headCommitId: string | null;
  /** The commit that should stay on screen: where HEAD is, or where a preview would put it. */
  focusedCommitId: string | null;
}

interface MovingPoint extends Point {
  target: Point;
  /** Seconds left before this point starts to move. Staggers the first reveal. */
  delay: number;
  /** 0 when just created, 1 when fully visible. */
  presence: number;
}

interface Strand {
  color: string;
  filamentCount: number;
  opacity: number;
  isDashed: boolean;
  seed: number;
}

type Path = (progress: number) => Point;

const MOVE_SPEED = 6.5;
const APPEAR_SPEED = 5;
const REVEAL_STAGGER_SECONDS = 0.09;
const FILAMENT_SPREAD = 6.5;
const BEND_WIDTH = 120;
const TIP_FUTURE_LENGTH = 90;
const MAX_FRAY = 62;
const PREVIEW_OPACITY = 0.4;

/**
 * Draws the strands on a canvas and moves the HTML knots and labels along with them.
 * React decides what exists; this class only decides where it is on each frame.
 */
export class TimelineAnimator {
  private readonly context: CanvasRenderingContext2D;
  private readonly prefersStillness = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly visibilityObserver: IntersectionObserver;
  private readonly points = new Map<string, MovingPoint>();
  private scene: TimelineScene | null = null;
  private emptiness = 1;
  private elapsedSeconds = 0;
  private previousTime: number | null = null;
  private frameRequest: number | null = null;
  private isVisible = true;

  constructor(
    private readonly stage: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly overlay: HTMLElement,
  ) {
    this.context = canvas.getContext("2d")!;
    this.visibilityObserver = new IntersectionObserver((entries) => {
      // A busy page can report several changes at once. The last one is how it is now.
      this.isVisible = entries.at(-1)!.isIntersecting;
      this.requestFrame();
    });
    this.visibilityObserver.observe(stage);
    stage.addEventListener("scroll", this.requestFrame, { passive: true });
    this.prefersStillness.addEventListener("change", this.requestFrame);
  }

  destroy(): void {
    this.visibilityObserver.disconnect();
    this.stage.removeEventListener("scroll", this.requestFrame);
    this.prefersStillness.removeEventListener("change", this.requestFrame);
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    this.frameRequest = null;
  }

  update(scene: TimelineScene): void {
    const isFirstScene = this.scene === null;
    const { layout, geometry } = scene;
    this.scene = scene;
    if (isFirstScene) this.emptiness = layout.commits.length === 0 ? 1 : 0;

    const liveKeys = new Set<string>();
    for (const commit of layout.commits) {
      liveKeys.add(commit.id);
      const target = geometry.commitPositions.get(commit.id)!;
      const parentPoint = this.points.get(commit.parents[0]);
      const delay = isFirstScene ? commit.column * REVEAL_STAGGER_SECONDS : 0;
      this.setTarget(commit.id, target, parentPoint ?? { x: target.x - 60, y: target.y }, delay);
    }
    for (const [key, target] of geometry.labelPositions) {
      liveKeys.add(key);
      const delay = isFirstScene ? layout.columnCount * REVEAL_STAGGER_SECONDS : 0;
      this.setTarget(key, target, { x: target.x, y: target.y + 12 }, delay);
    }
    for (const key of this.points.keys()) {
      if (!liveKeys.has(key)) this.points.delete(key);
    }

    this.keepHeadInView(scene, isFirstScene);
    this.requestFrame();
  }

  private setTarget(key: string, target: Point, start: Point, delay: number): void {
    const existingPoint = this.points.get(key);
    if (existingPoint) {
      existingPoint.target = target;
      return;
    }
    this.points.set(key, { x: start.x, y: start.y, target, delay, presence: 0 });
  }

  private keepHeadInView({ geometry, focusedCommitId }: TimelineScene, isFirstScene: boolean): void {
    const headPosition = focusedCommitId && geometry.commitPositions.get(focusedCommitId);
    if (!headPosition) return;
    const { scrollLeft, scrollTop, clientWidth, clientHeight } = this.stage;
    const isInView =
      headPosition.x > scrollLeft + 60 &&
      headPosition.x < scrollLeft + clientWidth - 90 &&
      headPosition.y > scrollTop + 70 &&
      headPosition.y < scrollTop + clientHeight - 50;
    if (isInView) return;
    this.stage.scrollTo({
      left: headPosition.x - clientWidth * 0.62,
      top: headPosition.y - clientHeight * 0.55,
      behavior: isFirstScene || this.prefersStillness.matches ? "instant" : "smooth",
    });
  }

  private readonly requestFrame = (): void => {
    if (this.frameRequest !== null || !this.isVisible) return;
    this.frameRequest = requestAnimationFrame(this.drawFrame);
  };

  private readonly drawFrame = (time: number): void => {
    this.frameRequest = null;
    if (!this.scene) return;

    const isStill = this.prefersStillness.matches;
    // Capped, so returning to a background tab doesn't cause a jump.
    const deltaSeconds = Math.min((time - (this.previousTime ?? time)) / 1000, 0.05);
    this.previousTime = time;
    if (!isStill) this.elapsedSeconds += deltaSeconds;

    this.movePoints(deltaSeconds, isStill);
    this.placeElements();
    this.drawStrands(this.scene);
    if (!isStill) this.requestFrame();
  };

  private movePoints(deltaSeconds: number, isStill: boolean): void {
    const moveRatio = isStill ? 1 : 1 - Math.exp(-MOVE_SPEED * deltaSeconds);
    const appearRatio = isStill ? 1 : 1 - Math.exp(-APPEAR_SPEED * deltaSeconds);
    for (const point of this.points.values()) {
      if (point.delay > 0 && !isStill) {
        point.delay -= deltaSeconds;
        continue;
      }
      point.x += (point.target.x - point.x) * moveRatio;
      point.y += (point.target.y - point.y) * moveRatio;
      point.presence += (1 - point.presence) * appearRatio;
    }
    const targetEmptiness = this.scene?.layout.commits.length === 0 ? 1 : 0;
    this.emptiness += (targetEmptiness - this.emptiness) * (isStill ? 1 : appearRatio * 0.6);
  }

  private placeElements(): void {
    for (const element of this.overlay.querySelectorAll<HTMLElement>("[data-timeline-key]")) {
      const point = this.points.get(element.dataset.timelineKey!);
      if (!point) continue;
      element.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px)`;
      element.style.opacity = point.presence.toFixed(2);
    }
  }

  private drawStrands({ layout, geometry, headCommitId }: TimelineScene): void {
    const { context, canvas, stage } = this;
    const { clientWidth: width, clientHeight: height } = stage;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);
    if (this.emptiness > 0.01) this.drawLooseFilaments(width, height);
    context.translate(-stage.scrollLeft, -stage.scrollTop);
    context.globalCompositeOperation = "lighter";

    const commitsById = new Map(layout.commits.map((commit) => [commit.id, commit]));
    const continuedIds = new Set<string>();
    for (const commit of layout.commits) {
      if (commit.isUnreachable || commit.change === "arriving") continue;
      commit.parents.forEach((parentId) => continuedIds.add(parentId));
    }

    layout.commits.forEach((commit, position) => {
      const point = this.points.get(commit.id);
      if (!point) return;
      const strand: Strand = {
        color: commit.isUnreachable
          ? VOID_COLOR
          : getStrandColor(layout.strandNames, commit.strand),
        filamentCount: commit.isUnreachable ? 2 : commit.lane === 0 ? 8 : 6,
        opacity:
          point.presence * (commit.isUnreachable ? 0.5 : commit.change ? PREVIEW_OPACITY : 1),
        isDashed: commit.isUnreachable,
        seed: position * 1.7,
      };

      if (commit.parents.length === 0 && !commit.isUnreachable) {
        this.drawOpenEnd(point, -point.x, strand);
      }
      commit.parents.forEach((parentId, parentPosition) => {
        const parentPoint = this.points.get(parentId);
        const parent = commitsById.get(parentId);
        if (!parentPoint || !parent) return;
        const isMergedIn = parentPosition > 0;
        this.drawStrand(connect(parentPoint, point, isMergedIn ? "end" : "start"), {
          ...strand,
          color:
            isMergedIn && !commit.isUnreachable
              ? getStrandColor(layout.strandNames, parent.strand)
              : strand.color,
        });
      });
      if (!commit.isUnreachable && !continuedIds.has(commit.id) && commit.change !== "arriving") {
        const length =
          commit.id === headCommitId ? geometry.contentWidth - point.x : TIP_FUTURE_LENGTH;
        this.drawOpenEnd(point, length, strand);
      }
    });
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
  }

  /** A bundle of filaments that spreads between commits and tightens into each knot. */
  private drawStrand(path: Path, strand: Strand): void {
    const start = path(0);
    const end = path(1);
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < 1) return;
    const sampleCount = Math.max(8, Math.min(40, Math.round(length / 6)));
    const spread = strand.isDashed ? 2 : FILAMENT_SPREAD * Math.min(1, length / 70);
    this.drawFilaments(
      path,
      strand,
      sampleCount,
      strand.color,
      (progress) => spread * Math.sin(progress * Math.PI) ** 0.75,
    );
  }

  /** The unwritten past or future: filaments fan out and fade away from a knot. */
  private drawOpenEnd(origin: Point, length: number, strand: Strand): void {
    const gradient = this.context.createLinearGradient(origin.x, 0, origin.x + length, 0);
    gradient.addColorStop(0, strand.color);
    gradient.addColorStop(1, `${strand.color}00`);
    const spread = Math.min(Math.abs(length) * 0.13, MAX_FRAY);
    const sampleCount = Math.max(26, Math.round(Math.abs(length) / 14));
    this.drawFilaments(
      (progress) => ({ x: origin.x + length * progress, y: origin.y }),
      strand,
      sampleCount,
      gradient,
      (progress) => spread * progress ** 1.35,
    );
  }

  private drawFilaments(
    path: Path,
    strand: Strand,
    sampleCount: number,
    style: string | CanvasGradient,
    getSpread: (progress: number) => number,
  ): void {
    const { context } = this;
    const samples = Array.from({ length: sampleCount + 1 }, (_, position) => {
      const progress = position / sampleCount;
      return { progress, spread: getSpread(progress), ...path(progress) };
    });
    context.strokeStyle = style;
    context.lineCap = "round";
    context.setLineDash(strand.isDashed ? [3, 7] : []);

    if (!strand.isDashed) {
      // Three soft layers read as a glow and are far cheaper than a canvas blur.
      for (const [width, alpha] of [[26, 0.035], [16, 0.05], [8, 0.08]]) {
        context.globalAlpha = alpha * strand.opacity;
        context.lineWidth = width;
        this.strokeSamples(samples, () => 0);
      }
    }
    for (let filament = 0; filament < strand.filamentCount; filament += 1) {
      const phase = strand.seed + filament * 2.4;
      const speed = 0.35 + (filament % 3) * 0.16;
      const waveCount = 2.2 + (filament % 4) * 0.7;
      const isCore = filament === 0;
      context.globalAlpha = (isCore ? 0.95 : 0.42) * strand.opacity;
      context.lineWidth = isCore ? 1.9 : 1;
      this.strokeSamples(
        samples,
        (progress) =>
          Math.sin(progress * waveCount * Math.PI + phase + this.elapsedSeconds * speed) *
          (isCore ? 0.35 : 1),
      );
    }
  }

  private strokeSamples(
    samples: (Point & { progress: number; spread: number })[],
    getWave: (progress: number) => number,
  ): void {
    const { context } = this;
    context.beginPath();
    for (const { x, y, progress, spread } of samples) {
      context.lineTo(x, y + getWave(progress) * spread);
    }
    context.stroke();
  }

  /** Before the first commit nothing is tied together yet. */
  private drawLooseFilaments(width: number, height: number): void {
    const { context } = this;
    context.strokeStyle = MAIN_COLOR;
    context.lineWidth = 1;
    context.setLineDash([]);
    for (let filament = 0; filament < 9; filament += 1) {
      const phase = filament * 1.9;
      const drift = this.elapsedSeconds * (0.16 + (filament % 3) * 0.05);
      context.globalAlpha = this.emptiness * (0.16 + (filament % 4) * 0.07);
      context.beginPath();
      for (let x = -20; x <= width + 20; x += 14) {
        const wave =
          Math.sin(x / (150 + filament * 13) + phase + drift) * 0.7 +
          Math.sin(x / 61 + phase * 2 - drift) * 0.18;
        context.lineTo(x, height / 2 + wave * height * 0.24);
      }
      context.stroke();
    }
  }
}

/** Branches bend soon after their parent; merges stay in their lane until the end. */
function connect(from: Point, to: Point, bendsAt: "start" | "end"): Path {
  const width = to.x - from.x;
  const bendShare = Math.min(0.72, BEND_WIDTH / Math.max(Math.abs(width), 1));
  // Leaves room for the caption under the knot before the strand dives past it.
  const bendStart = bendsAt === "start" ? Math.min(0.2, 1 - bendShare) : 1 - bendShare;
  return (progress) => {
    const bendProgress = Math.min(Math.max((progress - bendStart) / bendShare, 0), 1);
    const eased = bendProgress * bendProgress * (3 - 2 * bendProgress);
    return { x: from.x + width * progress, y: from.y + (to.y - from.y) * eased };
  };
}
