import { UpdateSettingsRequest } from "@/contract/me";
import { requireApiUser } from "@/modules/auth/server/session";
import { SettingsError, updateSettings } from "@/modules/settings/server/settings";
import { apiError, json, readJson, validationError } from "@/server/api";
import { requireDb } from "@/server/db";

export async function PATCH(request: Request) {
  const user = await requireApiUser(request);
  if (user instanceof Response) return user;

  const parsed = UpdateSettingsRequest.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);

  try {
    return json(await updateSettings(requireDb(), user.id, parsed.data));
  } catch (error) {
    if (error instanceof SettingsError) return apiError(400, error.code, error.message);
    throw error;
  }
}
