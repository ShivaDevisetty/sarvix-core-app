import { getAuth } from "@/modules/auth/server/auth";

// Better Auth endpoints: /api/auth/sign-up/email, /api/auth/sign-in/email, ...
export async function GET(request: Request) {
  return getAuth().handler(request);
}

export async function POST(request: Request) {
  return getAuth().handler(request);
}
