import { NextResponse } from "next/server";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { buildAvenciaVCard } from "@/lib/connect/contact";

export function GET() {
  const vcard = buildAvenciaVCard({
    displayName: AVENCIA_CONNECT_CONFIG.displayName,
    organization: AVENCIA_CONNECT_CONFIG.displayName,
    title: AVENCIA_CONNECT_CONFIG.category,
    note: AVENCIA_CONNECT_CONFIG.tagline,
    phones: [...AVENCIA_CONNECT_CONFIG.phoneLines],
  });

  return new NextResponse(vcard, {
    status: 200,
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": 'attachment; filename="Avencia.vcf"',
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
