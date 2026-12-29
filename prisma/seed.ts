// Registers the Kim F building and its 56 flats. Safe to run again: it does nothing if Kim F exists.
import "dotenv/config";
import { db } from "@/server/core";
import { createBuildingIn } from "@/server/people";

const found = await db.building.findUnique({ where: { name: "Kim F" }, include: { _count: { select: { flats: true } } } });
if (found) console.log(`Kim F is already registered with ${found._count.flats} flats.`);
else {
  await db.$transaction((tx) => createBuildingIn(tx, { name: "Kim F", code: "KF", type: "Residential Apartment", floors: 14, flatsPerFloor: 4 }), { timeout: 60_000 });
  console.log(`Kim F registered with ${await db.flat.count()} flats.`);
}
await db.$disconnect();
