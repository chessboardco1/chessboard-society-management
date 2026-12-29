import { can } from "@/lib/permissions";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Shell } from "@/components/shell";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession(), { role, buildingId, userId } = s.ctx;
  // The committee sees what needs doing on Home, so only owners get a number on the Menu button.
  const staff = can(role, "books.view"), news = staff ? 0 : await db.notification.count({ where: { userId, buildingId, readAt: null } });
  return <Shell building={s.building.name} home={staff ? "/" : "/my"} news={news}>{children}</Shell>;
}
