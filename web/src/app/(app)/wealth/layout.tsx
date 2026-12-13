export const metadata = { title: "Wealth · Sarvix Core" };

export default function WealthLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">{children}</div>;
}
