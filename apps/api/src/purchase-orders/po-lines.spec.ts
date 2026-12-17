import { planLineChanges, type ExistingLine } from './po-lines';

const line = (o: Partial<ExistingLine> & { id: string }): ExistingLine => ({
  releaseId: null, description: o.id, qtyOrdered: 5, qtyReceived: 0, unitCostIdr: 100_000, ...o,
});

describe('planLineChanges', () => {
  it('replaces every line of a fresh PO when none carry an id (draft behaviour)', () => {
    const r = planLineChanges([line({ id: 'a' }), line({ id: 'b' })], [{ description: 'new', qtyOrdered: 2, unitCostIdr: 50_000 }]);
    expect(r).toEqual({
      ok: true,
      update: [],
      create: [{ releaseId: null, description: 'new', qtyOrdered: 2, unitCostIdr: 50_000, totalIdr: 100_000 }],
      remove: ['a', 'b'],
    });
  });

  it('updates cost and quantity of a received line and adds a new one', () => {
    const r = planLineChanges(
      [line({ id: 'a', qtyReceived: 3, releaseId: 'r1' })],
      [{ id: 'a', releaseId: 'r1', description: 'A', qtyOrdered: 8, unitCostIdr: 90_000 }, { description: 'B', qtyOrdered: 1, unitCostIdr: 10 }],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.update).toEqual([{ id: 'a', releaseId: 'r1', description: 'A', qtyOrdered: 8, unitCostIdr: 90_000, totalIdr: 720_000 }]);
    expect(r.create).toHaveLength(1);
    expect(r.remove).toEqual([]);
  });

  it('refuses to remove, shrink below received, or re-link a received line', () => {
    const existing = [line({ id: 'a', qtyReceived: 3, releaseId: 'r1' })];
    expect(planLineChanges(existing, []).ok).toBe(false);
    expect(planLineChanges(existing, [{ id: 'a', releaseId: 'r1', description: 'A', qtyOrdered: 2, unitCostIdr: 1 }]).ok).toBe(false);
    expect(planLineChanges(existing, [{ id: 'a', releaseId: 'r2', description: 'A', qtyOrdered: 3, unitCostIdr: 1 }]).ok).toBe(false);
  });

  it('refuses unknown ids', () => {
    expect(planLineChanges([line({ id: 'a' })], [{ id: 'zz', description: 'x', qtyOrdered: 1, unitCostIdr: 1 }]).ok).toBe(false);
  });
});
