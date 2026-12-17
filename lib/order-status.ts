import type { OrderStatus } from "@prisma/client";

export function statusPill(status: OrderStatus): string {
  switch (status) {
    case "PAID":
    case "COMPLETED":
      return "pill pill-ok";
    case "PACKED":
    case "SHIPPED":
      return "pill pill-info";
    case "PENDING_PAYMENT":
      return "pill pill-warn";
    case "CANCELLED":
    case "REFUNDED":
      return "pill pill-danger";
    default:
      return "pill";
  }
}

export const statusLabel = (s: OrderStatus) => s.replace(/_/g, " ").toLowerCase();
