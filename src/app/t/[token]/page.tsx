import CandidateApp from "./CandidateApp";

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CandidateApp token={token} company={process.env.NEXT_PUBLIC_COMPANY_NAME || "Interview"} />;
}
