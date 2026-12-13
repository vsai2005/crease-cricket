// Resolve hook for running repo TypeScript under node --experimental-transform-types: the packages import siblings
// without an extension ('./config'), which Node's ESM resolver does not accept. Tries '.ts', then '/index.ts'.
// Usage: node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/<script>.ts
import { registerHooks } from 'node:module';
registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (!(specifier.startsWith('.') || specifier.startsWith('/')) || /\.[cm]?[jt]s$/.test(specifier)) throw error;
      for (const suffix of ['.ts', '/index.ts']) { try { return next(specifier + suffix, context); } catch { /* next */ } }
      throw error;
    }
  },
  // JSON imported without `with { type: 'json' }` (Vite allows it).
  load(url, context, next) {
    return next(url, url.endsWith('.json') ? { ...context, importAttributes: { ...context.importAttributes, type: 'json' } } : context);
  },
});
