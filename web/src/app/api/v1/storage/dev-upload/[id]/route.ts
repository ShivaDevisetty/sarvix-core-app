import { devUpload } from "@/modules/storage/server/dev-upload";

// Upload target for the local development provider only.
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  return devUpload(request, (await context.params).id);
}
