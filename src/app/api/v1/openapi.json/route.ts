import { NextResponse } from "next/server";
import { buildMunaraOpenApiSpec } from "@/lib/openapi";

export async function GET() {
  return NextResponse.json(buildMunaraOpenApiSpec(), {
    headers: {
      "Cache-Control": "public, max-age=300, s-maxage=600",
    },
  });
}
