export function sha256(bytes: Uint8Array | string, encoding?: 'hex' | 'base64'): string;
export function versionOf(sha: string): string;
export function assetVersions(publicDirectory?: string): Record<string, string>;
