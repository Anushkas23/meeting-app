export function getAllowedOrigins(publicOrigin: string, nodeEnv: string): Set<string> {
  const origins = new Set<string>([publicOrigin]);

  // Allow localhost Vite dev server and backend origin in development/test.
  if (nodeEnv !== 'production') {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
    origins.add('http://localhost:5000');
    origins.add('http://127.0.0.1:5000');
  }

  return origins;
}

export function isAllowedOrigin(
  origin: string | undefined,
  allowedOrigins: Set<string>,
  nodeEnv: string,
): boolean {
  if (!origin) {
    // Non-browser clients (e.g. Supertest, curl) omit Origin; allow outside strict browser checks.
    return nodeEnv !== 'production';
  }
  const normalized = origin.replace(/\/+$/, '');
  return allowedOrigins.has(normalized);
}
