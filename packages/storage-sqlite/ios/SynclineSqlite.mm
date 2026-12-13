// Runs SQL on the SQLite that ships with iOS. All work happens on one serial queue, in call order.

#import "SynclineSqlite.h"

#import <React/RCTInvalidating.h>
#import <Security/Security.h>
#import <sqlite3.h>

static const NSUInteger kMaxStatements = 64;

/** An open database and its prepared statements. */
@interface SynclineDatabase : NSObject
@end

@implementation SynclineDatabase {
  sqlite3 *_db;
  NSMutableDictionary<NSString *, NSValue *> *_statements;
}

- (NSError *)error
{
  NSString *message = _db ? @(sqlite3_errmsg(_db)) : @"out of memory";
  return [NSError errorWithDomain:@"SynclineSqlite" code:_db ? sqlite3_extended_errcode(_db) : SQLITE_NOMEM userInfo:@{NSLocalizedDescriptionKey : message}];
}

- (BOOL)openPath:(NSString *)path error:(NSError **)error
{
  _statements = [NSMutableDictionary new];
  // Readable in the background once the phone was unlocked after a restart.
  int flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX | SQLITE_OPEN_FILEPROTECTION_COMPLETEUNTILFIRSTUSERAUTHENTICATION;
  // fullfsync: on Apple systems a plain fsync may leave data in the drive's own cache.
  const char *setup = "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA fullfsync = 1;";
  if (sqlite3_open_v2(path.fileSystemRepresentation, &_db, flags, NULL) != SQLITE_OK || sqlite3_busy_timeout(_db, 5000) != SQLITE_OK ||
      sqlite3_exec(_db, setup, NULL, NULL, NULL) != SQLITE_OK) {
    *error = [self error];
    [self close];
    return NO;
  }
  return YES;
}

- (void)finalizeStatements
{
  for (NSValue *value in _statements.allValues) {
    sqlite3_finalize((sqlite3_stmt *)value.pointerValue);
  }
  [_statements removeAllObjects];
}

/** Closing rolls back a transaction that is still open. */
- (void)close
{
  [self finalizeStatements];
  sqlite3_close_v2(_db);
  _db = NULL;
}

- (sqlite3_stmt *)prepare:(NSString *)sql
{
  NSValue *cached = _statements[sql];
  if (cached) {
    return (sqlite3_stmt *)cached.pointerValue;
  }
  if (_statements.count >= kMaxStatements) {
    [self finalizeStatements];
  }
  sqlite3_stmt *statement = NULL;
  if (sqlite3_prepare_v2(_db, sql.UTF8String, -1, &statement, NULL) != SQLITE_OK) {
    return NULL;
  }
  _statements[sql] = [NSValue valueWithPointer:statement];
  return statement;
}

/** Returns the rows, or nil with an error. */
- (NSArray<NSArray<NSString *> *> *)run:(NSString *)sql params:(NSArray<NSString *> *)params error:(NSError **)error
{
  sqlite3_stmt *statement = [self prepare:sql];
  if (!statement) {
    *error = [self error];
    return nil;
  }
  NSMutableArray *rows = [NSMutableArray new];
  int result = SQLITE_OK;
  for (int i = 0; i < (int)params.count && result == SQLITE_OK; i++) {
    NSData *text = [params[i] dataUsingEncoding:NSUTF8StringEncoding];
    // For an empty string `bytes` may be NULL, which SQLite would store as NULL.
    result = sqlite3_bind_text(statement, i + 1, text.length ? (const char *)text.bytes : "", (int)text.length, SQLITE_TRANSIENT);
  }
  if (result == SQLITE_OK) {
    int columns = sqlite3_column_count(statement);
    while ((result = sqlite3_step(statement)) == SQLITE_ROW) {
      NSMutableArray *row = [NSMutableArray arrayWithCapacity:columns];
      for (int i = 0; i < columns; i++) {
        const unsigned char *text = sqlite3_column_text(statement, i);
        NSString *value = text ? [[NSString alloc] initWithBytes:text length:sqlite3_column_bytes(statement, i) encoding:NSUTF8StringEncoding] : nil;
        [row addObject:value ?: @""];
      }
      [rows addObject:row];
    }
  }
  if (result != SQLITE_DONE) {
    *error = [self error];
    rows = nil;
  }
  sqlite3_reset(statement);
  sqlite3_clear_bindings(statement);
  return rows;
}

@end

@interface SynclineSqlite () <RCTInvalidating>
@end

@implementation SynclineSqlite {
  dispatch_queue_t _queue;
  NSMutableDictionary<NSString *, SynclineDatabase *> *_databases;
}

RCT_EXPORT_MODULE()

- (instancetype)init
{
  if (self = [super init]) {
    _queue = dispatch_queue_create("dev.syncline.sqlite", DISPATCH_QUEUE_SERIAL);
    _databases = [NSMutableDictionary new];
  }
  return self;
}

/** Application Support/syncline. Not in backups: restored on a second device, it would be the same client twice. */
static NSURL *SynclineDirectory(NSError **error)
{
  NSURL *support = [NSFileManager.defaultManager URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:error];
  NSURL *directory = [support URLByAppendingPathComponent:@"syncline" isDirectory:YES];
  if (!directory || ![NSFileManager.defaultManager createDirectoryAtURL:directory withIntermediateDirectories:YES attributes:nil error:error] ||
      ![directory setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:error]) {
    return nil;
  }
  return directory;
}

static void SynclineReject(RCTPromiseRejectBlock reject, NSError *error)
{
  reject(@"SYNCLINE_SQLITE", [NSString stringWithFormat:@"%@ (code %ld)", error.localizedDescription, (long)error.code], error);
}

- (void)open:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_queue, ^{
    if (!self->_databases[name]) {
      NSError *error = nil;
      NSURL *directory = SynclineDirectory(&error);
      SynclineDatabase *database = [SynclineDatabase new];
      if (!directory || ![database openPath:[directory URLByAppendingPathComponent:[name stringByAppendingString:@".db"]].path error:&error]) {
        return SynclineReject(reject, error);
      }
      self->_databases[name] = database;
    }
    resolve(nil);
  });
}

- (void)run:(NSString *)name sql:(NSArray *)sql params:(NSArray *)params resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_queue, ^{
    SynclineDatabase *database = self->_databases[name];
    if (!database) {
      return reject(@"SYNCLINE_SQLITE", [NSString stringWithFormat:@"database \"%@\" is not open", name], nil);
    }
    NSArray *rows = @[];
    for (NSUInteger i = 0; i < sql.count; i++) {
      @autoreleasepool {
        NSError *error = nil;
        rows = [database run:sql[i] params:params[i] error:&error];
        if (!rows) {
          return SynclineReject(reject, error);
        }
      }
    }
    resolve(rows);
  });
}

- (void)close:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_queue, ^{
    [self->_databases[name] close];
    [self->_databases removeObjectForKey:name];
    resolve(nil);
  });
}

- (void)remove:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_queue, ^{
    if (self->_databases[name]) {
      return reject(@"SYNCLINE_SQLITE", [NSString stringWithFormat:@"database \"%@\" is open", name], nil);
    }
    NSError *error = nil;
    NSURL *directory = SynclineDirectory(&error);
    if (!directory) {
      return SynclineReject(reject, error);
    }
    // The database first: without it, what is left of the other two means nothing.
    for (NSString *suffix in @[ @".db", @".db-wal", @".db-shm" ]) {
      NSURL *file = [directory URLByAppendingPathComponent:[name stringByAppendingString:suffix]];
      if ([NSFileManager.defaultManager fileExistsAtPath:file.path] && ![NSFileManager.defaultManager removeItemAtURL:file error:&error]) {
        return SynclineReject(reject, error);
      }
    }
    resolve(nil);
  });
}

- (NSString *)randomBytes:(double)count
{
  NSMutableData *data = [NSMutableData dataWithLength:(NSUInteger)count];
  if (SecRandomCopyBytes(kSecRandomDefault, data.length, data.mutableBytes) != errSecSuccess) {
    arc4random_buf(data.mutableBytes, data.length);
  }
  const unsigned char *bytes = (const unsigned char *)data.bytes;
  NSMutableString *hex = [NSMutableString stringWithCapacity:data.length * 2];
  for (NSUInteger i = 0; i < data.length; i++) {
    [hex appendFormat:@"%02x", bytes[i]];
  }
  return hex;
}

/** The JavaScript runtime goes away, for example on a reload: a transaction it left open is rolled back. */
- (void)invalidate
{
  dispatch_async(_queue, ^{
    for (SynclineDatabase *database in self->_databases.allValues) {
      [database close];
    }
    [self->_databases removeAllObjects];
  });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeSynclineSqliteSpecJSI>(params);
}

@end
