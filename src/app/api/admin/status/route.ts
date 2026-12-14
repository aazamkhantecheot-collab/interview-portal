import { isAdmin, unauthorized } from "@/lib/auth";
import { aiProvider } from "@/lib/grade";
import { checkAll } from "@/lib/health";

/** Tests each outside service for real (called when the dashboard opens and on Refresh). */
export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  const provider = aiProvider();
  return Response.json({
    ...(await checkAll()),
    provider,
    model: provider === "openrouter" ? process.env.OPENROUTER_MODEL || "anthropic/claude-opus-5.5" : process.env.CLAUDE_MODEL || "claude-opus-5-5",
  });
}
