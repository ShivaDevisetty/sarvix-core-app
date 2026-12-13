import { requireAccount } from "@/modules/auth/server/account";
import { TripView } from "@/modules/travel/ui/trip";

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAccount();
  const { id } = await params;
  return <TripView id={id} />;
}
