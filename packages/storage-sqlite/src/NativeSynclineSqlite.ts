// The native module's interface. React Native's codegen reads this file in the app's build and
// makes the native side of it, so it may only use types codegen knows.

import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  open(name: string): Promise<void>;
  /** Run the statements in order; resolve with the rows of the last one. Every value is text. */
  run(name: string, sql: Array<string>, params: Array<Array<string>>): Promise<Array<Array<string>>>;
  close(name: string): Promise<void>;
  /** Delete the database's files. It must be closed. */
  remove(name: string): Promise<void>;
  /** Random bytes from the system, as hex. */
  randomBytes(count: number): string;
}

export default TurboModuleRegistry.get<Spec>('SynclineSqlite');
