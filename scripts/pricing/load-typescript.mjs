// Node 24 strips types directly; this hook resolves the catalogue's TS aliases
// and its JSON imports.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      return nextResolve(new URL(`../../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    }
    // The catalogue imports JSON (catalog/waterTanks.json) the way the
    // bundler allows, without `with { type: 'json' }`; Node needs the attribute.
    if (specifier.endsWith('.json')) {
      return { ...nextResolve(specifier, context), importAttributes: { type: 'json' } };
    }
    return nextResolve(specifier, context);
  },
});
