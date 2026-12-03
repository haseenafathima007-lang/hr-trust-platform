import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";

export default async function MePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  redirect(`/employees/${session.employeeId}`);
}
