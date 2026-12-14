// Syncline storage on op-sqlite (https://github.com/OP-Engineering/op-sqlite). Copy it into your app.
import { open, type DB } from '@op-engineering/op-sqlite';
import { sqlStorage, type SqlStatement } from '@dukodevs/syncline/sql';

export function opSqliteStorage(name = 'syncline') {
  let db: DB;
  return sqlStorage({
    async open() {
      db = open({ name: `${name}.db` });
      await db.execute('PRAGMA journal_mode = WAL');
      await db.execute('PRAGMA synchronous = FULL');
    },
    async run(statements: SqlStatement[]) {
      let rows: object[] = [];
      for (const { sql, params } of statements) ({ rows } = await db.execute(sql, params));
      return rows.map((row) => Object.values(row));
    },
    async close() {
      db.close();
    },
  });
}
