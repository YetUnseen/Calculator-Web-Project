// Lets Node run the TypeScript sources in tests. Node strips the types by itself; this only finds
// the file for imports written without an ending, as the bundler does.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    const bare = specifier.startsWith('.') && !/\.\w+$/.test(specifier);
    return next(bare ? `${specifier}.ts` : specifier, context);
  }
});
