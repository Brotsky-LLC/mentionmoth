// The optional billing provider's client entry (src/extensions/index.ts). Declared here so the app
// type-checks with or without the package installed; the package checks itself against this type.
declare module 'mm-billing/client' {
  const extension: import('./types').BillingClientExtension;
  export default extension;
}

declare module 'mm-billing/manifest' {
  const manifest: { id?: string; publicPaths?: string[]; upgradeSection?: string };
  export default manifest;
}
