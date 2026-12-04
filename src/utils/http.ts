export async function parseJsonResponse<T>(
  res: Response,
  fallbackMessage: string
): Promise<T & { error?: string }> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as T & { error?: string };
  } catch {
    const preview = raw.trim().slice(0, 120);
    throw new Error(
      res.ok
        ? `Received invalid JSON from server (${res.status}).`
        : `${fallbackMessage} (HTTP ${res.status}${preview ? `: ${preview}` : ''})`
    );
  }
}
