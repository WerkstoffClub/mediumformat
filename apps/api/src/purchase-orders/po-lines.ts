/** Pure plan for editing a PO's lines in place, so goods already received keep their line. */

export interface ExistingLine {
  id: string;
  releaseId: string | null;
  description: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostIdr: number;
}

export interface IncomingLine {
  id?: string;
  releaseId?: string | null;
  description: string;
  qtyOrdered: number;
  unitCostIdr: number;
}

type Fields = { releaseId: string | null; description: string; qtyOrdered: number; unitCostIdr: number; totalIdr: number };

export type LinePlan =
  | { ok: true; update: Array<{ id: string } & Fields>; create: Fields[]; remove: string[] }
  | { ok: false; error: string };

/**
 * Lines with an id update that line; lines without one are new; existing lines
 * left out are removed. A line with goods received can change its cost and
 * description and order more, but not drop below what arrived, switch release,
 * or be removed — the stock it booked would no longer match.
 */
export function planLineChanges(existing: ExistingLine[], incoming: IncomingLine[]): LinePlan {
  const byId = new Map(existing.map(l => [l.id, l]));
  const kept = new Set<string>();
  const update: Array<{ id: string } & Fields> = [];
  const create: Fields[] = [];

  for (const l of incoming) {
    if (l.qtyOrdered < 0 || l.unitCostIdr < 0) return { ok: false, error: 'Quantities and costs cannot be negative.' };
    const fields: Fields = {
      releaseId: l.releaseId ?? null,
      description: l.description.trim(),
      qtyOrdered: l.qtyOrdered,
      unitCostIdr: l.unitCostIdr,
      totalIdr: l.qtyOrdered * l.unitCostIdr,
    };
    if (!l.id) {
      create.push(fields);
      continue;
    }
    const prev = byId.get(l.id);
    if (!prev) return { ok: false, error: 'A line does not belong to this PO.' };
    if (kept.has(l.id)) return { ok: false, error: 'A line appears twice.' };
    kept.add(l.id);
    if (prev.qtyReceived > 0) {
      if (fields.qtyOrdered < prev.qtyReceived) {
        return { ok: false, error: `${prev.description}: ${prev.qtyReceived} already arrived, so it cannot be ordered as ${fields.qtyOrdered}.` };
      }
      if (fields.releaseId !== prev.releaseId) {
        return { ok: false, error: `${prev.description}: goods were received against this release, so it cannot be switched.` };
      }
    }
    update.push({ id: l.id, ...fields });
  }

  const remove: string[] = [];
  for (const l of existing) {
    if (kept.has(l.id)) continue;
    if (l.qtyReceived > 0) return { ok: false, error: `${l.description} has goods received and cannot be removed.` };
    remove.push(l.id);
  }
  return { ok: true, update, create, remove };
}
