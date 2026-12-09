import { useState, useSyncExternalStore } from "react";
import { router } from "./router";
import type { Portaal } from "@/portaal/portaalClient";
import type { PortaalStart } from "./portaal";
import { abonneerAlleenLezen, abonneerPortaalFilter, huidigPortaalFilter, isAlleenLezen, zetPortaalFilter } from "@/lib/portaalFilter";

/** Balk boven de app in het portaal: "← Portaal", het project, de opslagstatus en het filter op een object. */
export function PortaalBalk({ portaal, start }: { portaal: Portaal; start: PortaalStart }) {
  const status = useSyncExternalStore(start.bewaarder.abonneer, start.bewaarder.status);
  const filter = useSyncExternalStore(abonneerPortaalFilter, huidigPortaalFilter);
  const alleenLezen = useSyncExternalStore(abonneerAlleenLezen, isAlleenLezen);
  const [bezig, setBezig] = useState(false);
  const [overnemen, setOvernemen] = useState<"" | "bezig" | string>("");
  return (
    <div className="bg-mint/25 text-xs text-navy">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
        <span className="flex items-center gap-3">
          <button
            className="rounded border border-navy/30 bg-white px-2 py-1 hover:border-navy"
            title="Terug naar het Projectportaal"
            disabled={bezig}
            onClick={async () => {
              setBezig(true);
              await start.bewaarder.nu();
              portaal.terugNaarPortaal();
            }}
          >
            ← Portaal
          </button>
          <span>
            <strong>Projectportaal</strong> · {start.projectNaam}
          </span>
        </span>
        {status && (
          <span role="status" className="font-medium" data-portaal-status>
            {status}
          </span>
        )}
      </div>
      {alleenLezen && (
        <div role="alert" className="alleen-lezen border-t border-navy/10 bg-white px-4 py-2" data-portaal-alleen-lezen>
          <strong>Alleen lezen.</strong> Het Projectportaal heeft andere (nieuwere) logboekgegevens dan deze browser, bijvoorbeeld
          omdat het project opnieuw is ingelezen of elders is bijgewerkt. Er wordt niets naar het portaal geschreven en wijzigen is
          uitgeschakeld.{" "}
          <button
            className="ml-1 rounded bg-navy px-2 py-1 text-white disabled:opacity-60"
            disabled={overnemen === "bezig"}
            onClick={async () => {
              setOvernemen("bezig");
              try {
                await start.neemOver();
                setOvernemen("");
                router.ververs();
              } catch (e) {
                console.error(e);
                setOvernemen(e instanceof Error && e.message ? e.message : "Overnemen is mislukt.");
              }
            }}
          >
            Gegevens uit het portaal overnemen
          </button>
          <span className="ml-2 text-grijs">Dit vervangt de registraties van dit project in deze browser door die uit het portaal.</span>
          {overnemen && overnemen !== "bezig" && <span className="ml-2 text-rood">{overnemen}</span>}
        </div>
      )}
      {filter && (
        <div className="filterbalk border-t border-navy/10 bg-white/60 px-4 py-1.5">
          Gefilterd op {filter.naam}{" "}
          <button
            className="ml-1 rounded px-1.5 text-navy hover:bg-navy/10"
            aria-label="Filter opheffen"
            title="Filter opheffen"
            onClick={() => {
              zetPortaalFilter(null);
              router.ververs();
            }}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

/** Melding als het logboek niet in het portaal kan starten; er is dan niets naar het portaal geschreven. */
export function PortaalFout({ portaal, melding }: { portaal: Portaal; melding: string }) {
  return (
    <div className="mx-auto max-w-lg p-8 text-sm">
      <h1 className="text-xl font-semibold text-navy">Ontwerp logboek kon niet starten in het portaal</h1>
      <p className="mt-2" role="alert">{melding}</p>
      <p className="mt-2 text-grijs">Er is niets in het portaal gewijzigd.</p>
      <button className="mt-4 rounded border border-navy/30 bg-white px-3 py-1.5 hover:border-navy" onClick={() => portaal.terugNaarPortaal()}>
        ← Portaal
      </button>
    </div>
  );
}
