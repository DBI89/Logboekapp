// Filter op een object uit het Projectportaal ("Gefilterd op <objectnaam> ✕"). Alleen de browserversie in
// portaalmodus zet het (browser/portaal.ts); in Next en los geopend is het altijd null en verandert er niets.

export type PortaalFilter = {
  projectId: string;
  naam: string;
  /** Ids van logboek-objecten: het gekozen portaalobject en alles eronder, via de objectcode. */
  objectIds: Set<string>;
};

let huidig: PortaalFilter | null = null;
const luisteraars = new Set<() => void>();

export function zetPortaalFilter(f: PortaalFilter | null) {
  huidig = f;
  luisteraars.forEach((l) => l());
}

export function abonneerPortaalFilter(l: () => void) {
  luisteraars.add(l);
  return () => void luisteraars.delete(l);
}

export const huidigPortaalFilter = () => huidig;

/** Het filter als het voor dit project geldt, anders null. */
export const filterVoor = (projectId: string): PortaalFilter | null => (huidig && huidig.projectId === projectId ? huidig : null);

/** Hoort een registratie (met de objecten die hij raakt) bij het filter? Zonder filter altijd. */
export function binnenFilter(geraakt: Iterable<string> | undefined, ids: Set<string> | null): boolean {
  if (!ids) return true;
  for (const id of geraakt ?? []) if (ids.has(id)) return true;
  return false;
}

/** Objectboom beperkt tot de objecten in het filter; een object buiten het filter maakt plaats voor zijn kinderen. */
export function beperkBoom<T extends { id: string; kinderen: T[] }>(boom: T[], ids: Set<string> | null): T[] {
  if (!ids) return boom;
  return boom.flatMap((k) => (ids.has(k.id) ? [{ ...k, kinderen: beperkBoom(k.kinderen, ids) }] : beperkBoom(k.kinderen, ids)));
}

let modus = false;
/** Draait de app in het portaal? Alleen browser/portaal.ts zet dit; in Next en los geopend altijd false. */
export const zetPortaalModus = (aan: boolean) => void (modus = aan);
export const isPortaalModus = () => modus;

// Alleen lezen in het portaal (Ruling 23): het portaal heeft andere (nieuwere) logboekgegevens dan deze browser.
// Dan schrijft de app niets naar het portaal en weigert elke actie, tot de gebruiker de portaalgegevens overneemt.
let alleenLezen = false;
const alleenLezenLuisteraars = new Set<() => void>();
export function zetAlleenLezen(aan: boolean) {
  alleenLezen = aan;
  alleenLezenLuisteraars.forEach((l) => l());
}
export const isAlleenLezen = () => alleenLezen;
export function abonneerAlleenLezen(l: () => void) {
  alleenLezenLuisteraars.add(l);
  return () => void alleenLezenLuisteraars.delete(l);
}
