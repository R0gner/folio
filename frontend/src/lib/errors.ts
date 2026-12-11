/** Human-readable message of a thrown value (API errors carry the backend's message). */
export function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}
