// A stand-in for the storage of one of Cloudflare's Durable Objects, kept to its documented limits.
const KEYS_PER_CALL = 128;
const VALUE_LIMIT = 2 * 1024 * 1024;

function sizeOf(value) {
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function few(keys) {
  if (keys.length > KEYS_PER_CALL) throw new RangeError(`${keys.length} keys in one call`);
  return keys;
}

export class FakeStorage {
  values = new Map();
  alarm = null;

  async get(key) {
    if (!Array.isArray(key)) return structuredClone(this.values.get(key));
    return new Map(few(key).filter((one) => this.values.has(one)).map((one) => [one, structuredClone(this.values.get(one))]));
  }

  async put(key, value) {
    const entries = typeof key === "string" ? [[key, value]] : Object.entries(key);
    few(entries);
    for (const [name, one] of entries) {
      if (name.length + sizeOf(one) > VALUE_LIMIT) throw new RangeError(`${name} is too large`);
      this.values.set(name, structuredClone(one));
    }
  }

  async delete(key) {
    for (const one of Array.isArray(key) ? few(key) : [key]) this.values.delete(one);
  }

  async list({ prefix = "" } = {}) {
    const names = [...this.values.keys()].filter((name) => name.startsWith(prefix)).sort();
    return new Map(names.map((name) => [name, structuredClone(this.values.get(name))]));
  }

  async deleteAll() {
    this.values.clear();
    this.alarm = null;
  }

  async setAlarm(time) {
    this.alarm = Number(time);
  }
}

// The Worker with its one object, called as Cloudflare calls it.
export function hostedPreview({ worker, HostedPreview, keys }) {
  const storage = new FakeStorage();
  // Read each time, since a test may know them only once the Worker was "deployed".
  const env = {
    get KEYS() {
      return JSON.stringify(typeof keys === "function" ? keys() : keys);
    },
  };
  let object = new HostedPreview({ storage }, env);
  let objectCalls = 0;
  const stub = { fetch: (...args) => ((objectCalls += 1), object.fetch(new Request(...args))) };
  const ctx = { exports: { HostedPreview: { getByName: () => stub } } };
  return {
    storage,
    get objectCalls() {
      return objectCalls;
    },
    // Cloudflare drops an idle object from memory; only its storage stays.
    sleep: () => (object = new HostedPreview({ storage }, env)),
    ring: () => ((storage.alarm = null), object.alarm()),
    fetch: (path, init) => worker.fetch(new Request(`https://plumb-test.example.workers.dev${path}`, init), env, ctx),
  };
}
