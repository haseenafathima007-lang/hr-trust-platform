import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <main>
      <h1 className="text-2xl font-semibold">
        Signed in as {session.name} ({session.role})
      </h1>
    </main>
  );
}
