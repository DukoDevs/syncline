// Syncline storage on expo-sqlite (https://docs.expo.dev/versions/latest/sdk/sqlite/). Copy it into
// your app. It also works in Expo Go.
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { sqlStorage, type SqlStatement } from '@dukodevs/syncline/sql';

export function expoSqliteStorage(name = 'syncline') {
  let db: SQLiteDatabase;
  return sqlStorage({
    async open() {
      // Its own connection: other code in the app must not run inside our transactions.
      db = await openDatabaseAsync(`${name}.db`, { useNewConnection: true });
      await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL');
    },
    async run(statements: SqlStatement[]) {
      let rows: object[] = [];
      for (const { sql, params } of statements) rows = await db.getAllAsync<object>(sql, params);
      return rows.map((row) => Object.values(row));
    },
    close: () => db.closeAsync(),
  });
}
