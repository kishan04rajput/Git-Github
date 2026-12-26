import type { CSSProperties } from "react";
import type { Moment, SandboxHistory } from "@/session/sandbox-history";

interface RewindSliderProps {
  history: SandboxHistory;
  onRewind: (position: number) => void;
  onReturn: () => void;
}

/** Drags the sandbox back and forth through everything that changed it. */
export function RewindSlider({ history, onRewind, onReturn }: RewindSliderProps) {
  const { moments, position } = history;
  const lastPosition = moments.length - 1;
  const { command } = moments[position];
  const step = position === 0 ? "" : `${position} of ${lastPosition}: `;
  const cause = describeCause(moments[position], position);

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 border-t border-line px-5 pb-2 md:px-10 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,22rem)_auto] lg:pb-0">
      <label htmlFor="rewind" className="font-semibold">
        Rewind
      </label>
      <input
        id="rewind"
        type="range"
        min={0}
        max={lastPosition}
        value={position}
        onChange={(event) => onRewind(event.target.valueAsNumber)}
        aria-valuetext={`${step}${cause}`}
        className="rewind-range"
        style={{ "--progress": position / lastPosition } as CSSProperties}
      />
      <p
        aria-hidden="true"
        className="col-span-3 row-start-2 truncate text-ink-muted lg:col-span-1 lg:row-start-auto"
      >
        {step}
        <span className={command ? "font-mono text-sm text-ink" : ""}>{cause}</span>
      </p>
      {/* Hidden instead of removed, so the slider keeps its width while it is dragged. */}
      <button
        type="button"
        className={`font-semibold text-gold underline-offset-4 hover:underline ${position === lastPosition ? "invisible" : ""}`}
        onClick={onReturn}
      >
        Back to now
      </button>
    </div>
  );
}

function describeCause({ command }: Moment, position: number): string {
  if (position === 0) return "Where you started";
  return command ?? "a teammate pushed";
}
