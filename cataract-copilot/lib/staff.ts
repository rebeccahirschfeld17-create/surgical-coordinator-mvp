import { cookies } from "next/headers";
import { db } from "./db";

/** "Acting as" switcher stands in for auth in the demo. */
export async function actingAs(): Promise<string> {
  const c = (await cookies()).get("actingAs")?.value;
  if (c) return c;
  const first = await db.staffMember.findFirst({ orderBy: { name: "desc" } }); // Rosa Martinez
  return first?.name ?? "Staff";
}
