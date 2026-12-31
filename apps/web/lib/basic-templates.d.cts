export type BasicTemplate = {
  readonly id: string; readonly name: string; readonly description: string; readonly body: string;
  readonly audience: "approved" | "not-entered" | null; readonly schedule: { readonly days: number; readonly time: string } | null;
};
export const BASIC_TEMPLATES: readonly BasicTemplate[];
export function isBasicTemplate(id: unknown): boolean;
export function basicTemplateRecord(id: unknown): Record<string, unknown> | null;
export function withBasicTemplates(stored: unknown): unknown[];
