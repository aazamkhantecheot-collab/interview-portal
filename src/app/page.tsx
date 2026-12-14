import { loginMode } from "@/lib/candidateAuth";
import Portal from "./Portal";

/** The candidate portal: candidates log in here with their email and a code. HR uses /admin. */
export default function Home() {
  return <Portal company={process.env.NEXT_PUBLIC_COMPANY_NAME || "Interview"} testMode={loginMode() === "link"} />;
}
