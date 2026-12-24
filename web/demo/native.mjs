// Browser versions of the native modules that the request code imports. Data
// stays in memory, so a closed tab removes it.

export const nativeModules = {
  'react-native': `
    export const Platform = {OS: 'android', Version: 36, select: o => o.android ?? o.default};
    export const NativeModules = {};
    export class NativeEventEmitter { addListener() { return {remove() {}}; } }`,

  '@react-native-community/netinfo': `
    const state = () => ({isConnected: navigator.onLine, isInternetReachable: navigator.onLine, type: 'wifi'});
    export default {
      addEventListener(listener) {
        const tell = () => listener(state());
        addEventListener('online', tell);
        addEventListener('offline', tell);
        tell();
        return () => { removeEventListener('online', tell); removeEventListener('offline', tell); };
      },
      fetch: async () => state(),
      refresh: async () => state(),
    };`,

  'react-native-fs': `export default {DocumentDirectoryPath: '', exists: async () => false};`,

  'llama.rn': `
    export const initLlama = async () => { throw new Error('The browser demo has no local model'); };`,

  'react-native-keychain': `
    const saved = new Map();
    export const ACCESSIBLE = {}; export const STORAGE_TYPE = {};
    export const getGenericPassword = async ({service}) => saved.get(service) ?? false;
    export const setGenericPassword = async (username, password, {service}) => {
      saved.set(service, {username, password});
      return {service};
    };`,

  'react-native-mmkv': `
    export const createMMKV = () => {
      const values = new Map();
      return {
        getString: key => values.get(key), getNumber: key => values.get(key),
        getBoolean: key => values.get(key), set: (key, value) => values.set(key, value),
        remove: key => values.delete(key), contains: key => values.has(key),
        getAllKeys: () => [...values.keys()], clearAll: () => values.clear(),
      };
    };`,
};
