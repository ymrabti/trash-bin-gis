import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import App from "@/components/App";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <App user={session} />;
}
