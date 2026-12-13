// The React Native types this package names. React Native is not installed in this repo (ADR 0015),
// so this stands in for it when we build. It is not published. compat/native/ builds against the
// real one.
declare module 'react-native' {
  export interface TurboModule {
    getConstants?(): {};
  }
  export const TurboModuleRegistry: { get<T extends TurboModule>(name: string): T | null };
}
