package dev.syncline.sqlite;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.database.sqlite.SQLiteStatement;
import android.os.Build;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.WritableArray;
import java.io.File;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Runs SQL on the SQLite that ships with Android. All work happens on one thread, in call order.
 * Android ties a transaction to the thread that began it, so this is also what keeps it together.
 */
public class SynclineSqliteModule extends NativeSynclineSqliteSpec {
  public static final String NAME = "SynclineSqlite";

  private interface Work {
    Object run() throws Exception;
  }

  private final ExecutorService thread = Executors.newSingleThreadExecutor(r -> new Thread(r, "syncline-sqlite"));
  private final Map<String, SQLiteDatabase> databases = new HashMap<>();
  private final SecureRandom random = new SecureRandom();

  public SynclineSqliteModule(ReactApplicationContext context) {
    super(context);
  }

  @Override
  public String getName() {
    return NAME;
  }

  private void enqueue(Promise promise, Work work) {
    try {
      thread.execute(
          () -> {
            try {
              promise.resolve(work.run());
            } catch (Exception e) {
              promise.reject("SYNCLINE_SQLITE", e.getMessage(), e);
            }
          });
    } catch (RejectedExecutionException e) {
      promise.reject("SYNCLINE_SQLITE", "the React Native instance was destroyed", e);
    }
  }

  /** Not in backups: restored on a second device, it would be the same client twice. */
  private File file(String name) throws IOException {
    File directory = new File(getReactApplicationContext().getNoBackupFilesDir(), "syncline");
    if (!directory.isDirectory() && !directory.mkdirs()) {
      throw new IOException("cannot create " + directory);
    }
    return new File(directory, name + ".db");
  }

  private static SQLiteDatabase openDatabase(File file) {
    // By default Android deletes a damaged database, and with it changes that were never sent.
    // Keep it; the next statement reports the error.
    android.database.DatabaseErrorHandler keep = db -> {};
    int flags = SQLiteDatabase.CREATE_IF_NECESSARY | SQLiteDatabase.NO_LOCALIZED_COLLATORS;
    if (Build.VERSION.SDK_INT >= 28) {
      return SQLiteDatabase.openDatabase(
          file,
          new SQLiteDatabase.OpenParams.Builder()
              .addOpenFlags(flags)
              .setErrorHandler(keep)
              .setJournalMode("WAL")
              .setSynchronousMode("FULL")
              .build());
    }
    // Here FULL is already the system's setting for WAL.
    return SQLiteDatabase.openDatabase(file.getPath(), null, flags | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING, keep);
  }

  @Override
  public void open(String name, Promise promise) {
    enqueue(
        promise,
        () -> {
          if (!databases.containsKey(name)) {
            databases.put(name, openDatabase(file(name)));
          }
          return null;
        });
  }

  @Override
  public void run(String name, ReadableArray sql, ReadableArray params, Promise promise) {
    enqueue(
        promise,
        () -> {
          SQLiteDatabase db = databases.get(name);
          if (db == null) {
            throw new SQLiteException("database \"" + name + "\" is not open");
          }
          WritableArray rows = Arguments.createArray();
          for (int i = 0; i < sql.size(); i++) {
            rows = execute(db, sql.getString(i), params.getArray(i));
          }
          return rows;
        });
  }

  private static WritableArray execute(SQLiteDatabase db, String sql, ReadableArray params) {
    WritableArray rows = Arguments.createArray();
    // Android wants transactions through its own methods.
    switch (sql) {
      case "BEGIN IMMEDIATE":
        db.beginTransactionNonExclusive();
        return rows;
      case "COMMIT":
        db.setTransactionSuccessful();
        db.endTransaction();
        return rows;
      case "ROLLBACK":
        db.endTransaction();
        return rows;
    }
    String[] values = new String[params.size()];
    for (int i = 0; i < values.length; i++) {
      values[i] = params.getString(i);
    }
    if (!sql.startsWith("SELECT")) {
      try (SQLiteStatement statement = db.compileStatement(sql)) {
        statement.bindAllArgsAsStrings(values);
        statement.execute();
      }
      return rows;
    }
    try (Cursor cursor = db.rawQuery(sql, values)) {
      int columns = cursor.getColumnCount();
      while (cursor.moveToNext()) {
        WritableArray row = Arguments.createArray();
        for (int i = 0; i < columns; i++) {
          row.pushString(cursor.isNull(i) ? "" : cursor.getString(i));
        }
        rows.pushArray(row);
      }
    }
    return rows;
  }

  /** Closing rolls back a transaction that is still open. */
  private static void closeDatabase(SQLiteDatabase db) {
    while (db.inTransaction()) {
      db.endTransaction();
    }
    db.close();
  }

  @Override
  public void close(String name, Promise promise) {
    enqueue(
        promise,
        () -> {
          SQLiteDatabase db = databases.remove(name);
          if (db != null) {
            closeDatabase(db);
          }
          return null;
        });
  }

  @Override
  public void remove(String name, Promise promise) {
    enqueue(
        promise,
        () -> {
          if (databases.containsKey(name)) {
            throw new SQLiteException("database \"" + name + "\" is open");
          }
          File file = file(name);
          if (file.exists() && !SQLiteDatabase.deleteDatabase(file)) {
            throw new IOException("cannot delete " + file);
          }
          return null;
        });
  }

  @Override
  public String randomBytes(double count) {
    byte[] bytes = new byte[(int) count];
    random.nextBytes(bytes);
    StringBuilder hex = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) {
      hex.append(Character.forDigit((b >> 4) & 0xf, 16)).append(Character.forDigit(b & 0xf, 16));
    }
    return hex.toString();
  }

  /** The JavaScript runtime goes away, for example on a reload: a transaction it left open is rolled back. */
  @Override
  public void invalidate() {
    try {
      thread.execute(
          () -> {
            for (SQLiteDatabase db : databases.values()) {
              closeDatabase(db);
            }
            databases.clear();
          });
      thread.shutdown();
    } catch (RejectedExecutionException e) {
      // Already invalidated.
    }
    super.invalidate();
  }
}
