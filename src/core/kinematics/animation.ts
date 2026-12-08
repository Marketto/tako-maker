/* Programma dell'animazione dei movimenti: ogni giunto va avanti e indietro nel suo movimento
   libero (i perni che girano liberi fanno un giro intero), con uno sfasamento tra giunti vicini
   così le catene ondeggiano. Lo usano l'anteprima 3D e il file glTF animato. */
import type { MotionReport } from './motion';

export const ANIMATION = {
  /** Durata di un ciclo (s). */
  periodS: 4,
  /** Quota del movimento libero usata (lascia un margine dagli urti). */
  amplitude: 0.85,
  /** Sfasamento tra un giunto e il successivo (frazione di ciclo). */
  phaseStep: 0.12,
};

export interface MotionProgram {
  periodS: number;
  /** Giunti che si muovono nell'animazione. */
  joints: string[];
  valuesAt(seconds: number): Record<string, number>;
}

/** `only`: anima solo questi giunti (gli altri restano fermi nella posizione disegnata). */
export function motionProgram(m: MotionReport | null | undefined, only?: string[]): MotionProgram | null {
  const moving = (m?.joints ?? []).filter((j) => (j.full || j.range[1] - j.range[0] > 1e-6) && (!only || only.includes(j.id)));
  if (!moving.length) return null;
  const T = ANIMATION.periodS;
  return {
    periodS: T,
    joints: moving.map((j) => j.id),
    valuesAt(s: number) {
      const out: Record<string, number> = {};
      moving.forEach((j, i) => {
        const phase = 2 * Math.PI * (s / T - i * ANIMATION.phaseStep);
        if (j.full) {
          out[j.id] = ((s / T) * 360) % 360;
          return;
        }
        // Parte dalla posizione disegnata (0) e oscilla tra i due estremi liberi.
        const [lo, hi] = j.range;
        const f = Math.sin(phase);
        out[j.id] = (f >= 0 ? hi : -lo) * f * ANIMATION.amplitude;
      });
      return out;
    },
  };
}
