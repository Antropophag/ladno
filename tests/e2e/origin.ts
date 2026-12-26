const port = Number(process.env.E2E_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid E2E_PORT');
export const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${port}`;
