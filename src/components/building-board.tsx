import { today } from "@/lib/dates";
import { flatPositions } from "@/server/positions";
import { windowsOf } from "@/server/lists";
import { Elevation, Key, type Tr } from "./elevation";

/** Every flat in the building and who has paid, for owners and staff alike. Owners cannot open other flats, and phone numbers are not shown. */
export async function BuildingBoard({ buildingId, T }: { buildingId: string; T: Tr }) {
  const windows = windowsOf(await flatPositions(buildingId, today())).map((w) => ({ ...w, mobile: null }));
  return (
    <section>
      <div className="mb-2 flex items-end justify-between gap-3"><h2>{T("Who has paid")}</h2></div>
      <div className="panel p-5">
        <p className="mb-3 text-mute">{T("Every flat in the building, with its payment status.")}</p>
        <Elevation windows={windows} readOnly T={T} />
        <Key T={T} />
      </div>
    </section>
  );
}
