import { registerHooks } from "node:module";

// Resolve extensionless TypeScript imports when running directly under Node.
registerHooks({
  resolve(specifier, context, next) {
    return next(
      /^\.\/[^./]+$/.test(specifier) && context.parentURL?.endsWith(".ts")
        ? `${specifier}.ts`
        : specifier,
      context,
    );
  },
});
