import { redirect } from "next/navigation";

// Root entry → dashboard. Middleware redirects to /login if unauthenticated.
export default function RootIndex() {
  redirect("/dashboard");
}
