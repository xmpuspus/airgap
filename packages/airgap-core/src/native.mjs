// Replaces the phone modules of the app with the options of the caller. Each
// value is the source of a small module. `__airgap` is set by build.mjs.

export const nativeModules = {
  'react-native': `
    export const Platform = {OS: 'android', Version: 36, select: o => o.android ?? o.default};
    export const NativeModules = {};
    export class NativeEventEmitter { addListener() { return {remove() {}}; } }`,

  '@react-native-community/netinfo': `
    const {options} = __airgap;
    const state = () => {
      const online = options.isOnline ? Boolean(options.isOnline()) : true;
      return {isConnected: online, isInternetReachable: online, type: 'wifi'};
    };
    export default {
      addEventListener(listener) {
        __airgap.tellConnection = () => listener(state());
        __airgap.tellConnection();
        return () => {};
      },
      fetch: async () => state(),
    };`,

  // Only signed updates from a server need this, and the package takes records from the caller.
  tweetnacl: 'export default {};',

  // Search by meaning uses the caller's function in place of a model file.
  'react-native-fs': `
    export default {
      DocumentDirectoryPath: '',
      exists: async () => Boolean(__airgap.options.meaning),
      hash: async () => __airgap.options.meaning.model,
    };`,

  'llama.rn': `
    export const initLlama = async () => ({
      embedding: async text => ({embedding: await __airgap.options.meaning.embed(text)}),
      release: async () => {},
    });`,

  // The caller owns the storage and its encryption. It opens at once, so the
  // outbox is readable before the first question.
  './secureStorage': `
    const memory = new Map();
    const fallback = {
      getItem: key => memory.get(key) ?? null,
      setItem: (key, value) => void memory.set(key, value),
      removeItem: key => void memory.delete(key),
    };
    export const clearSecureStore = id => getSecureStore(id).clearAll();
    export const getSecureStore = id => {
      const storage = __airgap.options.storage ?? fallback;
      const at = key => (__airgap.options.storageKey ?? 'airgap') + '.' + id + '.' + key;
      const read = key => {
        const text = storage.getItem(at(key));
        try {
          return text === null || text === undefined ? undefined : JSON.parse(text);
        } catch {
          return undefined;
        }
      };
      const keys = () => [read('keys')].flat().filter(key => typeof key === 'string');
      const store = {
        getString: read, getNumber: read, getBoolean: read,
        contains: key => read(key) !== undefined,
        getAllKeys: keys,
        set(key, value) {
          storage.setItem(at(key), JSON.stringify(value));
          if (!keys().includes(key)) storage.setItem(at('keys'), JSON.stringify([...keys(), key]));
        },
        remove(key) {
          storage.removeItem(at(key));
          storage.setItem(at('keys'), JSON.stringify(keys().filter(other => other !== key)));
        },
        clearAll() { keys().forEach(key => storage.removeItem(at(key))); storage.removeItem(at('keys')); },
      };
      return store;
    };`,

  // Hermes can lack a crypto object. A request ID must differ, not be secret.
  uuid: `
    let count = 0;
    const part = () => Math.random().toString(36).slice(2, 12);
    export const v4 = () =>
      globalThis.crypto?.randomUUID?.() ??
      [Date.now().toString(36), (count += 1).toString(36), part(), part()].join('-');`,
};
