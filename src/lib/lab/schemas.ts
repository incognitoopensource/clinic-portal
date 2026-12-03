import { z } from "zod";
import { LAB_ORDER_STATUSES } from "@/lib/types/domain";

export const MAX_LAB_RESULT_NOTES_LENGTH = 4000;

export const updateLabOrderStatusSchema = z.object({
  orderId: z.string().uuid("Select a valid lab order."),
  status: z.enum(LAB_ORDER_STATUSES, {
    message: "Select a valid order status.",
  }),
});
export type UpdateLabOrderStatusInput = z.infer<
  typeof updateLabOrderStatusSchema
>;

export const saveLabResultNotesSchema = z.object({
  orderId: z.string().uuid("Select a valid lab order."),
  resultNotes: z
    .string({
      message:
        "Enter result notes as text, or save a blank value to clear them.",
    })
    .trim()
    .max(
      MAX_LAB_RESULT_NOTES_LENGTH,
      `Result notes must be ${MAX_LAB_RESULT_NOTES_LENGTH} characters or fewer.`,
    )
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
});
export type SaveLabResultNotesInput = z.input<typeof saveLabResultNotesSchema>;

export const uploadLabReportSchema = z.object({
  orderId: z.string().uuid("Select a valid lab order."),
});
export type UploadLabReportInput = z.input<typeof uploadLabReportSchema>;
