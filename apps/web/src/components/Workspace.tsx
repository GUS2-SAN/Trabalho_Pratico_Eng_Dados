"use client";

import { entities, type Mode } from "@/lib/entities";
import { Dashboard } from "./Dashboard";
import { EntityCrud } from "./EntityCrud";
import { Shell } from "./Shell";

export function Workspace({ mode, entityKey }: { mode: Mode; entityKey?: string }) {
  const entity = entities[mode].find(item => item.key === entityKey);
  return <Shell mode={mode} current={entity?.key ?? "dashboard"}>{entity ? <EntityCrud mode={mode} entity={entity} key={`${mode}/${entity.key}`} /> : <Dashboard mode={mode} key={mode} />}</Shell>;
}
