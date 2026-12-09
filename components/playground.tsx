"use client";
import { useState } from "react";
import { z } from "zod";
export const playgroundSchema = z.object({
  type: z.literal("gradient_descent"),
  learningRate: z.number().min(0.01).max(2).default(0.3),
  curvature: z.number().min(0.1).max(5).default(1),
  initial: z.number().min(-4).max(4).default(3),
});
export function GradientPlayground({ config }: { config?: unknown }) {
  const result = playgroundSchema.safeParse(
    config || { type: "gradient_descent" },
  );
  const settings = result.success
    ? result.data
    : { type: "gradient_descent", learningRate: 0.3, curvature: 1, initial: 3 };
  const [rate, setRate] = useState(settings.learningRate),
    [curvature, setCurvature] = useState(settings.curvature),
    [initial, setInitial] = useState(settings.initial),
    [steps, setSteps] = useState(8);
  const trajectory = [initial];
  for (let i = 0; i < steps; i++)
    trajectory.push(trajectory.at(-1)! * (1 - rate * curvature));
  const x = (value: number) => 220 + value * 42,
    y = (value: number) =>
      210 - Math.min(180, ((curvature * value * value) / 2) * 18);
  const lossPath = Array.from({ length: 161 }, (_, i) => {
    const value = -4 + i / 20;
    return `${i ? "L" : "M"}${x(value)},${y(value)}`;
  }).join(" ");
  return (
    <section className="playground">
      <div className="sg-section-header-block">
        <h2>Gradient descent laboratory</h2>
      </div>
      <p>
        A simulated quadratic example: L(x) = ½ax². Each update is x ← (1 −
        ηa)x. Explore how the step size changes convergence.
      </p>
      <svg
        viewBox="0 0 440 250"
        role="img"
        aria-label="Quadratic loss function and simulated gradient descent iterates"
      >
        <line
          x1="20"
          y1="210"
          x2="420"
          y2="210"
          stroke="var(--sg-graph-edge)"
        />
        <line x1="220" y1="20" x2="220" y2="220" stroke="var(--sg-border)" />
        <path
          d={lossPath}
          fill="none"
          stroke="var(--sg-series-1)"
          strokeWidth="2"
        />
        {trajectory
          .slice(0, -1)
          .map((value, i) =>
            Math.abs(value) < 5 && Math.abs(trajectory[i + 1]) < 5 ? (
              <line
                key={i}
                x1={x(value)}
                y1={y(value)}
                x2={x(trajectory[i + 1])}
                y2={y(trajectory[i + 1])}
                stroke="var(--sg-series-3)"
                strokeDasharray="4 3"
              />
            ) : null,
          )}
        {trajectory.map((value, i) =>
          Math.abs(value) < 5 ? (
            <g key={i}>
              <circle
                cx={x(value)}
                cy={y(value)}
                r={i === steps ? 6 : 4}
                fill={i === steps ? "var(--sg-series-2)" : "var(--sg-series-3)"}
              />
              <title>
                Step {i}, x={value.toFixed(4)}
              </title>
            </g>
          ) : null,
        )}
        <text x="405" y="233" fill="var(--sg-muted)" fontSize="13">
          x
        </text>
        <text x="18" y="20" fill="var(--sg-muted)" fontSize="13">
          Loss
        </text>
      </svg>
      <div className="form-grid">
        <label className="field">
          Learning rate η: {rate.toFixed(2)}
          <input
            type="range"
            min=".01"
            max="2"
            step=".01"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
          />
        </label>
        <label className="field">
          Curvature a: {curvature.toFixed(1)}
          <input
            type="range"
            min=".1"
            max="5"
            step=".1"
            value={curvature}
            onChange={(e) => setCurvature(Number(e.target.value))}
          />
        </label>
        <label className="field">
          Initial x: {initial.toFixed(1)}
          <input
            type="range"
            min="-4"
            max="4"
            step=".1"
            value={initial}
            onChange={(e) => setInitial(Number(e.target.value))}
          />
        </label>
        <label className="field">
          Steps: {steps}
          <input
            type="range"
            min="1"
            max="20"
            value={steps}
            onChange={(e) => setSteps(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="sg-inline-info-block">
        {Math.abs(1 - rate * curvature) < 1
          ? "Convergent"
          : Math.abs(1 - rate * curvature) === 1
            ? "At the stability boundary"
            : "Divergent"}
        : |1 − ηa| = {Math.abs(1 - rate * curvature).toFixed(2)}. Final x ={" "}
        {trajectory.at(-1)!.toPrecision(4)}.
      </div>
      <details>
        <summary>Inspect numerical updates</summary>
        <table>
          <thead>
            <tr>
              <th>Step</th>
              <th>x</th>
              <th>Loss</th>
            </tr>
          </thead>
          <tbody>
            {trajectory.map((value, i) => (
              <tr key={i}>
                <td>{i}</td>
                <td>{value.toPrecision(5)}</td>
                <td>{((curvature * value * value) / 2).toPrecision(5)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="caption">
        Supplementary simulated example. This is not an original lecture figure
        or an empirical result.
      </p>
    </section>
  );
}
