export const TTL_MS: number;
export const MAX_ROOMS: number;
export const MAX_BODY: number;
export const CODE_RE: RegExp;
export class Rendezvous {
  rooms: Map<string, { offer: string; answer?: string; at: number }>;
  handle(request: { method: string; room: string | null; side: string | null; body?: string }, now?: number): { status: number; body?: string };
}
