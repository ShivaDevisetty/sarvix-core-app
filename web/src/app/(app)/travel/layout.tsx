export const metadata = { title: "Travel · Sarvix Core" };

export default function TravelLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-5">{children}</div>;
}
