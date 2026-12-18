import { z } from "zod";

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const CaseTitleSchema = z
  .string()
  .min(3, "Название должно содержать не менее 3 символов.")
  .max(160, "Название не должно превышать 160 символов.")
  .refine((v) => !/[\r\n]/.test(v), "Название должно быть в одну строку.")
  .refine((v) => v === v.trim(), "Название не должно начинаться или заканчиваться пробелом.");

export const CaseStatusApiSchema = z.enum(["IN_PROGRESS", "ON_HOLD", "CLOSED"]);

export const CreateCaseSchema = z
  .object({
    title: CaseTitleSchema,
    description: z.string().trim().min(10, "Описание должно содержать не менее 10 символов.").max(2000),
    category: z.string().trim().min(2).max(120),
    clientName: z.string().trim().min(2, "Укажите наименование клиента.").max(160),
    clientInn: z.string().trim().regex(/^\d{10,12}$/, "ИНН должен содержать 10 или 12 цифр.").optional(),
    status: CaseStatusApiSchema.optional(),
  })
  .strict();

export const PatchCaseSchema = z
  .object({
    title: CaseTitleSchema.optional(),
    description: z.string().trim().min(10).max(2000).optional(),
    status: CaseStatusApiSchema.optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length >= 1, {
    message: "Необходимо передать хотя бы одно изменяемое поле (title, description или status).",
  });

export const CreateEventSchema = z
  .object({
    kind: z.enum(["OPENED", "DEADLINE", "HEARING"]),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата должна быть в формате YYYY-MM-DD."),
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().min(5).max(1000),
  })
  .strict();

export const LinkMaterialSchema = z
  .discriminatedUnion("type", [
    z
      .object({
        type: z.literal("document"),
        externalId: z.string().trim().min(3).max(120),
        folderId: z.enum(["contracts", "appendices", "court", "evidence"]).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("email"),
        externalMessageId: z.string().trim().min(3).max(200),
        category: z.enum(["client", "court", "counterparty"]).optional(),
      })
      .strict(),
  ]);

export function caseStatusLabelRu(status: "IN_PROGRESS" | "ON_HOLD" | "CLOSED"): string {
  if (status === "IN_PROGRESS") return "В работе";
  if (status === "ON_HOLD") return "Приостановлено";
  return "Закрыто";
}

export function caseStatusTone(status: "IN_PROGRESS" | "ON_HOLD" | "CLOSED"): "blue" | "amber" | "green" {
  if (status === "IN_PROGRESS") return "blue";
  if (status === "ON_HOLD") return "amber";
  return "green";
}

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}
