/** روابط الإشعارات: مسارات داخلية معروفة فقط */
export const safeLink = (u: unknown): string | null => { if (typeof u !== 'string') return null; const m = /^\/(reservation|contract|receipt|ticket|service|property-services|visitors)\/[0-9a-f-]{36}$/.exec(u); return m || ['/payments', '/notifications', '/updates', '/services', '/visitors', '/vehicles'].includes(u) ? u : null; };
