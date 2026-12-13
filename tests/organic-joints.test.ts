import { describe, expect, it } from "vitest";
import { evaluateDesign } from "../src/core/geometry/evaluate";
import { applyOps, DesignError } from "../src/core/design/ops";
import type { Design } from "../src/core/types";
import { manifold } from "./fixtures";

const ORIENT = {
  bed: [256, 256, 256] as [number, number, number],
  overhangDeg: {},
  bridgeMm: {},
};

/** Corpo ovale con una zampa disegnata dentro il corpo: un volume unico, staccato da una giuntura a sfera. */
function critter(
  ball?: number,
  legs = 1,
  strategy: "single" | "separate" = "single",
): Design {
  const leg = (i: number) => ({
    id: `zampa${i}`,
    name: `Zampa ${i}`,
    filamentId: "f1",
    shape: {
      op: "union" as const,
      children: [
        {
          op: "sphere" as const,
          r: 9,
          at: [i * 30 - 20, 14, 10] as [number, number, number],
        },
        {
          op: "cylinder" as const,
          h: 20,
          r: 6,
          at: [i * 30 - 20, 14, -10] as [number, number, number],
        },
      ],
    },
  });
  return {
    version: 1,
    name: "Bestiolina",
    intendedUse: { children: false },
    parts: [
      {
        id: "corpo",
        name: "Corpo",
        filamentId: "f1",
        shape: { op: "sphere", r: 22, scale: [2, 1, 0.8], at: [0, 0, 18] },
      },
      ...Array.from({ length: legs }, (_, i) => leg(i)),
    ],
    joints: Array.from({ length: legs }, (_, i) => ({
      id: `anca${i}`,
      type: "rotary" as const,
      partA: "corpo",
      partB: `zampa${i}`,
      axis: "y" as const,
      origin: [i * 30 - 20, 14, 10] as [number, number, number],
      radius: 5,
      ...(ball ? { ball } : {}),
    })),
    printPlan: { strategy, connection: "none" },
  };
}

describe("giunture organiche", () => {
  it("giuntura a sfera: la zampa prende la sfera, il corpo resta continuo e libero", async () => {
    const w = await manifold();
    const r = evaluateDesign(w, critter(10), {}, {}, ORIENT);
    expect(r.errors).toEqual([]);
    const corpo = r.parts.find((p) => p.id === "corpo")!;
    const zampa = r.parts.find((p) => p.id === "zampa0")!;
    // La zampa ha guadagnato la calotta di corpo dentro la sfera: sporge oltre la sua forma disegnata (y=5..23).
    expect(zampa.bbox.min[1]).toBeLessThan(5);
    // Il corpo non contiene più la sfera: ha perso volume rispetto a quello disegnato.
    const plain = evaluateDesign(
      w,
      { ...critter(), joints: [] },
      {},
      {},
      ORIENT,
    );
    expect(corpo.volume).toBeLessThan(
      plain.parts.find((p) => p.id === "corpo")!.volume - 500,
    );
    // E le due parti non si toccano (c'è il gioco).
    expect(r.overlaps).toEqual([]);
  });

  it('"ball" solo sui perni rotanti e con un raggio sensato', () => {
    const d = critter();
    expect(() =>
      applyOps(d, [{ op: "update_joint", id: "anca0", patch: { ball: 1 } }]),
    ).toThrow(DesignError);
    expect(
      applyOps(d, [{ op: "update_joint", id: "anca0", patch: { ball: 9 } }])
        .joints[0].ball,
    ).toBe(9);
  });

  it("unione morbida: il raccordo aggiunge materiale solo dove le forme si incontrano", async () => {
    const w = await manifold();
    const shape = (blend?: number): Design => ({
      version: 1,
      name: "Testa",
      intendedUse: { children: false },
      parts: [
        {
          id: "testa",
          name: "Testa",
          filamentId: "f1",
          shape: {
            op: "union",
            ...(blend ? { blend } : {}),
            children: [
              { op: "sphere", r: 15, at: [0, 0, 15] },
              { op: "cylinder", h: 12, r: 6, at: [0, 0, 26] },
            ],
          },
        },
      ],
      joints: [],
      printPlan: { strategy: "single", connection: "none" },
    });
    const hard = evaluateDesign(w, shape(), {}, {}, ORIENT).parts[0];
    const soft = evaluateDesign(w, shape(3), {}, {}, ORIENT).parts[0];
    expect(soft.volume).toBeGreaterThan(hard.volume + 10);
    expect(soft.bbox.max[2]).toBeCloseTo(hard.bbox.max[2], 1);
    expect(() =>
      applyOps(shape(), [
        {
          op: "update_part",
          id: "testa",
          shape: {
            op: "difference",
            blend: 2,
            children: [{ op: "sphere", r: 5 }],
          } as never,
        },
      ]),
    ).toThrow(DesignError);
  });

  it("giocattolo snodato grande: perni a scatto, pezzi separati", async () => {
    const w = await manifold();
    for (const strategy of ["separate", "single"] as const) {
      const r = evaluateDesign(w, critter(9, 2, strategy), {}, {}, ORIENT);
      expect(r.errors).toEqual([]);
      expect(r.jointModes).toEqual({ anca0: "snap", anca1: "snap" });
      // Con la giuntura a sfera il perno a scatto resta dentro la zampa: non sporge oltre il fianco.
      const corpo = r.parts.find((p) => p.id === "corpo")!;
      expect(corpo.bbox.max[1]).toBeLessThan(22.1);
    }
  });
});
