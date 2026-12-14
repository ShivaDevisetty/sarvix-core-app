import { FitnessNav } from "@/modules/fitness/ui/nav";

export const metadata = { title: "Fitness · Sarvix Core" };

export default function FitnessLayout({ children }: { children: React.ReactNode }) {
  return (
    // The page title shows above the tabs, as in the other sections, while the
    // tabs stay in place between pages.
    <div className="flex flex-col gap-5 [&>div]:contents [&>div>header]:order-first">
      <FitnessNav />
      {children}
    </div>
  );
}
