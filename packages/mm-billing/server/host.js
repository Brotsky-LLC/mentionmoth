// The services the MentionMoth app hands this provider (lib/extensions/billing.js in the app).
// Modules read them through these forwarding objects, so they can be required before the app
// calls createBillingProvider(host).
let services = null;
const need = () => {
  if (!services) throw new Error('mm-billing was used before the app created the provider.');
  return services;
};
// Methods are bound to the real service; classes (admin.AdminError) are passed as they are.
const forward = (name, bind = true) => new Proxy({}, {
  get(_, key) {
    const target = need()[name];
    const value = target[key];
    return bind && typeof value === 'function' ? value.bind(target) : value;
  },
});

module.exports = {
  install(host) {
    if (!host?.db || !host.freeQuota || !host.admin) throw new Error('mm-billing needs the db, freeQuota and admin host services.');
    services = host;
  },
  /** @type {any} */
  db: forward('db'),
  /** @type {any} */
  freeQuota: forward('freeQuota'),
  /** @type {{ AdminError: new (status: number, message: string) => Error & { status: number }, assertAdmin: (access: any) => void }} */
  admin: /** @type {any} */ (forward('admin', false)),
};
