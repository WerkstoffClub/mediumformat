import type { Prisma } from "@prisma/client";

// Storefront search: title ("Artist — Title"), catalogue number, or exact SKU.
export function searchWhere(q: string): Prisma.ProductWhereInput {
  return {
    status: "ACTIVE",
    OR: [
      { title: { contains: q, mode: "insensitive" } },
      { release: { is: { catno: { contains: q, mode: "insensitive" } } } },
      { variants: { some: { sku: { equals: q, mode: "insensitive" } } } },
    ],
  };
}
