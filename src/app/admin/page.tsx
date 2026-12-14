import AdminApp from "./AdminApp";

export const metadata = { title: "Hiring dashboard" };

export default function Page() {
  return <AdminApp company={process.env.NEXT_PUBLIC_COMPANY_NAME || "Interview Portal"} />;
}
