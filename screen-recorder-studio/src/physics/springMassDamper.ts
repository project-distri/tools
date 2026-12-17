/**
 * @module physics/springMassDamper
 *
 * Analytic 2D closed-form damped harmonic oscillator solver across all 4 physical regimes
 * (Underdamped, CriticallyDamped, Overdamped, OverdampedDegenerate), avoiding Euler integration
 * timestep drift across 30 fps / 60 fps playback, scrubbing, and export.
 */

export const CRITICAL_EPSILON = 0.01;
export const REST_VELOCITY_THRESHOLD = 0.0001;
export const REST_DISPLACEMENT_THRESHOLD = 0.00001;

export interface Vec2 {
  x: number;
  y: number;
}

export interface SpringConfig {
  tension: number;
  mass: number;
  friction: number;
}

export type SpringRegime =
  | "underdamped"
  | "critically-damped"
  | "overdamped"
  | "overdamped-degenerate";

export type CameraSpringPresetId = "mellow" | "smooth" | "balanced" | "snappy" | "instant";

export const CAMERA_SPRING_PRESETS: Record<
  Exclude<CameraSpringPresetId, "instant">,
  SpringConfig
> = {
  mellow: { tension: 170, mass: 1.0, friction: 26 },
  smooth: { tension: 240, mass: 1.0, friction: 31 },
  balanced: { tension: 320, mass: 1.0, friction: 36 },
  snappy: { tension: 520, mass: 1.0, friction: 44 },
};

/** Resolves a {@link CameraSpringPresetId} (including `"instant"` step cuts) into physical spring parameters. */
export function resolveCameraSpringConfig(preset: CameraSpringPresetId = "smooth"): SpringConfig {
  if (preset === "instant") {
    return { tension: 2800, mass: 0.4, friction: 95 };
  }
  return CAMERA_SPRING_PRESETS[preset] ?? CAMERA_SPRING_PRESETS.smooth;
}

export interface PreparedSpringStep {
  readonly regime: SpringRegime;
  readonly solve: (displacement: number, velocity: number) => [number, number];
}

/**
 * Computes closed-form step transition coefficients for `[dtMs, omega0, zeta]`.
 * Exported directly so unit tests can assert exact convergence across every physical regime.
 */
export function buildClosedFormSpringStep(
  dtMs: number,
  tension: number,
  mass: number,
  friction: number
): PreparedSpringStep {
  const t = Math.max(0, dtMs) / 1000;
  const safeMass = Math.max(0.001, mass);
  const stiffness = Math.max(0, tension);
  const damping = Math.max(0, friction);

  const omega0 = Math.sqrt(stiffness / safeMass);
  const zeta = stiffness <= 0 ? 1 : damping / (2 * Math.sqrt(stiffness * safeMass));

  if (omega0 <= 0) {
    return {
      regime: "critically-damped",
      solve: (d, v) => [d + v * t, v],
    };
  }

  if (zeta < 1 - CRITICAL_EPSILON) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const bDivisor = Math.max(1e-4, omegaD);
    const decay = Math.exp(-zeta * omega0 * t);
    const cosTerm = Math.cos(omegaD * t);
    const sinTerm = Math.sin(omegaD * t);
    return {
      regime: "underdamped",
      solve: (displacement, velocity) => {
        const a = displacement;
        const b = (velocity + displacement * zeta * omega0) / bDivisor;
        const newDisp = decay * (a * cosTerm + b * sinTerm);
        const newVel =
          decay *
          ((b * omegaD - a * zeta * omega0) * cosTerm -
            (a * omegaD + b * zeta * omega0) * sinTerm);
        return [newDisp, newVel];
      },
    };
  }

  if (zeta > 1 + CRITICAL_EPSILON) {
    const sqrtTerm = Math.sqrt(zeta * zeta - 1);
    const s1 = -omega0 * (zeta - sqrtTerm);
    const s2 = -omega0 * (zeta + sqrtTerm);
    const denom = s1 - s2;
    if (Math.abs(denom) < 1e-10) {
      const sAvg = 0.5 * (s1 + s2);
      const decay = Math.exp(sAvg * t);
      return {
        regime: "overdamped-degenerate",
        solve: (displacement, velocity) => {
          const c = velocity - displacement * sAvg;
          const newDisp = decay * (displacement + c * t);
          const newVel = decay * (c + sAvg * (displacement + c * t));
          return [newDisp, newVel];
        },
      };
    }

    const e1 = Math.exp(s1 * t);
    const e2 = Math.exp(s2 * t);
    return {
      regime: "overdamped",
      solve: (displacement, velocity) => {
        const c1 = (velocity - displacement * s2) / denom;
        const c2 = displacement - c1;
        const newDisp = c1 * e1 + c2 * e2;
        const newVel = c1 * s1 * e1 + c2 * s2 * e2;
        return [newDisp, newVel];
      },
    };
  }

  const decay = Math.exp(-omega0 * t);
  return {
    regime: "critically-damped",
    solve: (displacement, velocity) => {
      const a = displacement;
      const b = velocity + displacement * omega0;
      const newDisp = decay * (a + b * t);
      const newVel = decay * (b - omega0 * (a + b * t));
      return [newDisp, newVel];
    },
  };
}

/** 2D closed-form spring-mass-damper simulation with step-coefficient caching. */
export class SpringMassDamperSimulation {
  private tension: number;
  private mass: number;
  private friction: number;

  position: Vec2 = { x: 0, y: 0 };
  velocity: Vec2 = { x: 0, y: 0 };
  targetPosition: Vec2 = { x: 0, y: 0 };

  private cachedKey: string | null = null;
  private cachedStep: PreparedSpringStep | null = null;

  constructor(config: SpringConfig) {
    this.tension = config.tension;
    this.mass = config.mass;
    this.friction = config.friction;
  }

  setConfig(config: SpringConfig): void {
    this.tension = config.tension;
    this.mass = config.mass;
    this.friction = config.friction;
  }

  setPosition(pos: Vec2): void {
    this.position = { x: pos.x, y: pos.y };
  }

  setVelocity(vel: Vec2): void {
    this.velocity = { x: vel.x, y: vel.y };
  }

  setTargetPosition(target: Vec2): void {
    this.targetPosition = { x: target.x, y: target.y };
  }

  isAtRest(): boolean {
    return (
      this.position.x === this.targetPosition.x &&
      this.position.y === this.targetPosition.y &&
      this.velocity.x === 0 &&
      this.velocity.y === 0
    );
  }

  private getStep(dtMs: number): PreparedSpringStep {
    const key = `${dtMs}|${this.tension}|${this.mass}|${this.friction}`;
    if (this.cachedKey === key && this.cachedStep) {
      return this.cachedStep;
    }
    const step = buildClosedFormSpringStep(dtMs, this.tension, this.mass, this.friction);
    this.cachedKey = key;
    this.cachedStep = step;
    return step;
  }

  run(dtMs: number): Vec2 {
    if (dtMs <= 0) return this.position;

    const step = this.getStep(dtMs);
    const dispX = this.position.x - this.targetPosition.x;
    const dispY = this.position.y - this.targetPosition.y;

    const [newDispX, newVelX] = step.solve(dispX, this.velocity.x);
    const [newDispY, newVelY] = step.solve(dispY, this.velocity.y);

    this.position = {
      x: this.targetPosition.x + newDispX,
      y: this.targetPosition.y + newDispY,
    };
    this.velocity = { x: newVelX, y: newVelY };

    const dispMag = Math.hypot(newDispX, newDispY);
    const velMag = Math.hypot(newVelX, newVelY);
    if (dispMag < REST_DISPLACEMENT_THRESHOLD && velMag < REST_VELOCITY_THRESHOLD) {
      this.position = { x: this.targetPosition.x, y: this.targetPosition.y };
      this.velocity = { x: 0, y: 0 };
    }
    return this.position;
  }

  /**
   * Advances continuously toward a linearly moving target with constant velocity `(vx, vy)` in
   * units per second so constant-speed pointer glides do not incur a 1-frame phase delay.
   */
  runTowardMovingTarget(dtMs: number, targetVelocity: Vec2): Vec2 {
    if (dtMs <= 0) return this.position;
    if (this.tension <= 0 || (targetVelocity.x === 0 && targetVelocity.y === 0)) {
      const t = dtMs / 1000;
      this.targetPosition = {
        x: this.targetPosition.x + targetVelocity.x * t,
        y: this.targetPosition.y + targetVelocity.y * t,
      };
      return this.run(dtMs);
    }

    const step = this.getStep(dtMs);
    const t = dtMs / 1000;
    const trail = this.friction / this.tension;

    const solveAxis = (pos: number, vel: number, start: number, tv: number): [number, number] => {
      const offset = pos - start + trail * tv;
      const [newOffset, newOffsetVel] = step.solve(offset, vel - tv);
      return [start + tv * t - trail * tv + newOffset, tv + newOffsetVel];
    };

    const [nx, vx] = solveAxis(
      this.position.x,
      this.velocity.x,
      this.targetPosition.x,
      targetVelocity.x
    );
    const [ny, vy] = solveAxis(
      this.position.y,
      this.velocity.y,
      this.targetPosition.y,
      targetVelocity.y
    );

    this.targetPosition = {
      x: this.targetPosition.x + targetVelocity.x * t,
      y: this.targetPosition.y + targetVelocity.y * t,
    };
    this.position = { x: nx, y: ny };
    this.velocity = { x: vx, y: vy };
    return this.position;
  }
}
