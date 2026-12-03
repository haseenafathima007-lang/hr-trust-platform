import { getSession } from "@/lib/auth/session";
import { navigation } from "@/lib/auth/nav";
import { notFound } from "next/navigation";
export default async function ComingSoon({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const section = (await searchParams).section;
  const session = await getSession();
  const item = navigation.find(
    (n) => n.slug === section && session && n.roles.includes(session.role),
  );
  if (!item) notFound();
  return (
    <main>
      <h1 className="text-2xl font-semibold">{item.label}</h1>
      <p>Coming soon</p>
    </main>
  );
}
