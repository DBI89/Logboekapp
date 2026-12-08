import { describe, it, expect, afterEach } from "vitest";
import { beperkBoom, binnenFilter, filterVoor, zetPortaalFilter } from "@/lib/portaalFilter";

type K = { id: string; kinderen: K[] };
const k = (id: string, ...kinderen: K[]): K => ({ id, kinderen });

afterEach(() => zetPortaalFilter(null));

describe("portaalfilter", () => {
  it("zonder filter (los en in Next) verandert er niets", () => {
    expect(filterVoor("p1")).toBeNull();
    const boom = [k("a", k("b"))];
    expect(beperkBoom(boom, null)).toBe(boom);
    expect(binnenFilter(["x"], null)).toBe(true);
  });

  it("geldt alleen voor het project van het portaal", () => {
    zetPortaalFilter({ projectId: "p1", naam: "Gemaal", objectIds: new Set(["b"]) });
    expect(filterVoor("p1")?.naam).toBe("Gemaal");
    expect(filterVoor("p2")).toBeNull();
  });

  it("boom: alleen objecten binnen het filter, met hun onderliggende objecten binnen het filter", () => {
    const boom = [k("a", k("b", k("c"), k("d")), k("e")), k("f")];
    expect(beperkBoom(boom, new Set(["b", "c"]))).toEqual([k("b", k("c"))]);
    expect(beperkBoom(boom, new Set(["c", "e"]))).toEqual([k("c"), k("e")]);
    expect(beperkBoom(boom, new Set())).toEqual([]);
  });

  it("registratie hoort bij het filter als een geraakt object erin zit", () => {
    const ids = new Set(["b"]);
    expect(binnenFilter(["a", "b"], ids)).toBe(true);
    expect(binnenFilter(["a"], ids)).toBe(false);
    expect(binnenFilter(undefined, ids)).toBe(false);
  });
});
