export interface FakeArea {
  store: Map<string, unknown>;
  get(key: string): Promise<Record<string, unknown>>;
  set(obj: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
  failGet?: boolean;
  failSet?: boolean;
  failRemove?: boolean;
}

function makeArea(): FakeArea {
  const area: FakeArea = {
    store: new Map<string, unknown>(),
    async get(key: string) {
      if (area.failGet) throw new Error("area unavailable");
      const value = area.store.get(key);
      return value === undefined ? {} : { [key]: value };
    },
    async set(obj: Record<string, unknown>) {
      if (area.failSet) throw new Error("area unavailable");
      for (const [k, v] of Object.entries(obj)) area.store.set(k, v);
    },
    async remove(key: string) {
      if (area.failRemove) throw new Error("area unavailable");
      area.store.delete(key);
    },
  };
  return area;
}

export interface FakePermissions {
  granted: Set<string>;
  contains(query: { origins?: string[] }): Promise<boolean>;
  request(query: { origins?: string[] }): Promise<boolean>;
  remove(query: { origins?: string[] }): Promise<boolean>;
}

function makePermissions(): FakePermissions {
  const perms: FakePermissions = {
    granted: new Set<string>(),
    async contains(query) {
      return (query.origins ?? []).every((o) => perms.granted.has(o));
    },
    async request(query) {
      for (const o of query.origins ?? []) perms.granted.add(o);
      return true;
    },
    async remove(query) {
      for (const o of query.origins ?? []) perms.granted.delete(o);
      return true;
    },
  };
  return perms;
}

export interface FakeChrome {
  runtime: { id: string };
  storage: { local: FakeArea; sync: FakeArea; session: FakeArea };
  permissions: FakePermissions;
}

export function installChrome(): FakeChrome {
  const fake: FakeChrome = {
    runtime: { id: "test-extension-id" },
    storage: { local: makeArea(), sync: makeArea(), session: makeArea() },
    permissions: makePermissions(),
  };
  (globalThis as unknown as { chrome: unknown }).chrome = fake;
  return fake;
}

export function clearChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = undefined;
}
