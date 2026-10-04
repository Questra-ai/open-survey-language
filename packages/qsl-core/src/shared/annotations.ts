import { z } from "zod";

/** Opaque frontend annotations. Unknown tags are valid and have no QSL semantics. */
export const AnnotationTagsSchema = z.array(z.string());
export type AnnotationTags = z.infer<typeof AnnotationTagsSchema>;
