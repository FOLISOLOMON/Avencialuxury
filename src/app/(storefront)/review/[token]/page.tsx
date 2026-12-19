import React from "react";
import type { Metadata } from "next";
import { getPublicReviewContextByToken } from "@/lib/services/verified-reviews";
import { VerifiedReviewFormClient } from "@/components/storefront/VerifiedReviewFormClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verified Purchase Review",
  robots: { index: false, follow: false },
};

export default async function PublicReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const result = await getPublicReviewContextByToken(token);

  return (
    <div className="bg-white text-black">
      <VerifiedReviewFormClient
        token={token}
        initialState={result.state}
        initialContext={result.context}
      />
    </div>
  );
}
