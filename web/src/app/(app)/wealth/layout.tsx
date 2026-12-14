export const metadata = { title: "Wealth · Sarvix Core" };

export default function WealthLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-5">{children}</div>;
}
