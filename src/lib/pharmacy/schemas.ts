import { z } from "zod";
import { PHARMACY_ORDER_STATUSES } from "@/lib/types/domain";

export const advancePharmacyOrderStatusSchema = z.object({
  orderId: z.string().uuid("Select a valid medication order."),
  status: z.enum(PHARMACY_ORDER_STATUSES, {
    message: "Select a valid order status.",
  }),
});
export type AdvancePharmacyOrderStatusInput = z.infer<
  typeof advancePharmacyOrderStatusSchema
>;
