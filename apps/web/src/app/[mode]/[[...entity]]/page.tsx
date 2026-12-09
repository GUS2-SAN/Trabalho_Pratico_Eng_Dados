import { notFound } from "next/navigation";
import { Workspace } from "@/components/Workspace";
import { entities } from "@/lib/entities";
import { demoEnvironmentLabel } from "@/lib/demo-environment";

export default async function Page({ params }: { params: Promise<{ mode: string; entity?: string[] }> }) {
  const { mode, entity } = await params;
  if (mode !== "relacional" && mode !== "nosql") notFound();
  if (entity && (entity.length !== 1 || !entities[mode].some(item => item.key === entity[0]))) notFound();
  return <Workspace mode={mode} entityKey={entity?.[0]} environmentLabel={await demoEnvironmentLabel()} />;
}
