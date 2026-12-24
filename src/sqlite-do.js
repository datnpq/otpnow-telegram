/** SQLite inside a Cloudflare Durable Object. Foreign keys are always enforced there. */
export function durableObjectDriver(storage) {
  return {
    exec: (sql) => { storage.sql.exec(sql); },
    all: (sql, args) => storage.sql.exec(sql, ...args).toArray(),
    run(sql, args) {
      storage.sql.exec(sql, ...args).toArray();
      return storage.sql.exec('SELECT changes() AS n').one().n;
    },
    tx: (fn) => storage.transactionSync(fn),
    close: () => {},
  };
}
