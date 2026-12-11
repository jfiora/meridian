function GateReadout() {
  return (
    <div className="gate-copy">
      <p className="eyebrow font-mono">Longitude</p>
      <p className="gate-degree tabular-nums">
        <span className="gate-figure">180</span>°
      </p>
      <span className="gate-line" aria-hidden="true">
        <span className="gate-line-fill" />
      </span>
    </div>
  );
}

export function GateOverlay() {
  return (
    <div className="gate" role="status" aria-label="Loading">
      <div className="gate-veil" />
      <canvas className="world" aria-hidden="true" />
      <GateReadout />
      <button className="gate-skip" type="button">
        Skip
      </button>
    </div>
  );
}
