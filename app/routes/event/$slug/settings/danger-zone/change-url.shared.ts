import { z } from "zod";

export function createChangeURLSchema(options: {
  locales: {
    validation: {
      slug: {
        minLength: string;
        maxLength: string;
        pattern: string;
      };
    };
  };
}) {
  const { locales } = options;

  const schema = z.object({
    slug: z
      .string(locales.validation.slug.pattern)
      .min(3, { error: locales.validation.slug.minLength })
      .max(50, { error: locales.validation.slug.maxLength })
      .regex(/^[a-z0-9-_]+$/, { error: locales.validation.slug.pattern }),
  });
  return schema;
}
