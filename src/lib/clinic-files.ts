import {
  clinicFileMimeTypeSchema,
  type ClinicFileMimeType,
  MAX_CLINIC_FILE_BYTES,
} from "@/lib/types/domain";

const MAX_SANITIZED_FILENAME_LENGTH = 120;

/**
 * Reduces a user-supplied file name to a safe Storage object segment while
 * keeping a readable extension. `fallback` names the file when nothing usable
 * survives (e.g. "prescription" or "report").
 */
export function sanitizeFileName(
  rawName: string,
  fallback = "prescription",
): string {
  const baseName = rawName.split(/[/\\]/).pop() ?? "";
  const sanitized = baseName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^[._-]+/, "")
    .slice(0, MAX_SANITIZED_FILENAME_LENGTH);
  return sanitized.length > 0 ? sanitized : fallback;
}

/**
 * AD-4: verifies the file's leading bytes really match the declared MIME type,
 * so a renamed executable cannot masquerade as a PDF or image.
 */
export function matchesMagicBytes(
  bytes: Uint8Array,
  mimeType: ClinicFileMimeType,
): boolean {
  switch (mimeType) {
    case "application/pdf":
      return (
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d
      );
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/jpeg":
      return (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
  }
}

/**
 * Shared validator for the private `clinic-files` bucket. `label` names the
 * domain file so messages read naturally for both prescriptions and lab
 * reports ("Prescription file must be 10 MB or smaller.").
 */
export async function validateClinicFileUpload(
  entry: FormDataEntryValue | null,
  label: string,
): Promise<
  | { ok: true; file: File; mimeType: ClinicFileMimeType }
  | { ok: false; error: string }
> {
  const capitalisedLabel = label.charAt(0).toUpperCase() + label.slice(1);

  if (!(entry instanceof File)) {
    return { ok: false, error: `Please select a ${label} file to upload.` };
  }
  if (entry.size <= 0) {
    return {
      ok: false,
      error: `Selected file is empty. Please choose a valid ${label} file.`,
    };
  }
  if (entry.size > MAX_CLINIC_FILE_BYTES) {
    return {
      ok: false,
      error: `${capitalisedLabel} file must be 10 MB or smaller.`,
    };
  }
  const mimeParsed = clinicFileMimeTypeSchema.safeParse(entry.type);
  if (!mimeParsed.success) {
    return {
      ok: false,
      error: "Only PDF, PNG, JPEG, and WebP files are allowed.",
    };
  }
  const headerBytes = new Uint8Array(await entry.slice(0, 12).arrayBuffer());
  if (!matchesMagicBytes(headerBytes, mimeParsed.data)) {
    return {
      ok: false,
      error:
        "File contents do not match an allowed PDF, PNG, JPEG, or WebP format.",
    };
  }
  return { ok: true, file: entry, mimeType: mimeParsed.data };
}
