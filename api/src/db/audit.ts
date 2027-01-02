import type { Tx } from './tx.ts';

export interface AuditEntry {
  actorId: string | null; // null when the system acted
  action: string;
  entity: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value));

export async function audit(tx: Tx, entry: AuditEntry): Promise<void> {
  await tx.query(
    `insert into audit_logs (actor_id, action, entity, entity_id, before, after, reason)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [entry.actorId, entry.action, entry.entity, entry.entityId, json(entry.before), json(entry.after), entry.reason],
  );
}
