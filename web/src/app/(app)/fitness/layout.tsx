import { FitnessNav } from "@/modules/fitness/ui/nav";

export const metadata = { title: "Fitness · Sarvix Core" };

export default function FitnessLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
      <FitnessNav />
      {children}
    </div>
  );
}
