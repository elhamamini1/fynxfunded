// Local preview only: a signed-in visitor and a profile kept in memory.
const user = { userId: "preview-user" };
export const useAuth = () => ({ user, signOut: async () => {} });
export const db = {}, auth = null, isFirebaseConfigured = false;
const row: Record<string, unknown> = { id: "preview-user" };
const snap = () => ({ data: () => ({ ...row }), metadata: { hasPendingWrites: false, fromCache: false } });
export const doc = () => ({});
export const getDocFromServer = async () => snap();
export const updateDoc = async (_r: unknown, v: object) => { Object.assign(row, v); };
export const runTransaction = async (_db: unknown, f: (tx: unknown) => Promise<void>) => f({ get: async () => snap(), update: (_r: unknown, v: object) => Object.assign(row, v) });
export const onSnapshot = () => () => {};
