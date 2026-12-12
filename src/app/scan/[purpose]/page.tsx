import { notFound } from "next/navigation";

import { Scanner } from "@/components/scan/scanner";
import { getPurpose, listPurposes } from "@/purposes";

export const dynamicParams = false;

export function generateStaticParams() {
  return listPurposes()
    .filter((purpose) => purpose.usesCamera)
    .map((purpose) => ({ purpose: purpose.id }));
}

export default async function ScanPage({ params }: { params: Promise<{ purpose: string }> }) {
  const { purpose: purposeId } = await params;
  const purpose = getPurpose(purposeId);

  if (!purpose?.usesCamera) notFound();

  return <Scanner purposeId={purpose.id} />;
}
