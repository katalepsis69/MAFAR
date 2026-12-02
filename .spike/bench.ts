import { Hono } from "hono";
import { Database } from "bun:sqlite";

const db = new Database(":memory:");
db.run("CREATE TABLE seq(type_code TEXT, yr INT, last_number INT, PRIMARY KEY(type_code, yr))");
db.run("INSERT INTO seq VALUES('END',2026,0)");

const alloc = db.query(
  "UPDATE seq SET last_number = last_number + 1 WHERE type_code=? AND yr=? RETURNING last_number",
);

const app = new Hono();
app.get("/health", (c) => c.json({ ok: true }));
app.get("/docs/:n", (c) => {
  const n = Number(c.req.param("n"));
  return c.json({
    items: Array.from({ length: Math.min(n, 50000) }, (_, i) => ({
      doc_code: `MAFAR-END-2026-${String(i + 1).padStart(5, "0")}`,
      title: `Document ${i}`,
    })),
  });
});

const t0 = performance.now();
const server = Bun.serve({ port: 0, fetch: app.fetch });
const ready = performance.now() - t0;

const base = `http://localhost:${server.port}`;
const warm = performance.now();
await fetch(`${base}/health`);
const firstReq = performance.now() - warm;

console.log(`Bun.serve cold start: ${ready.toFixed(0)} ms`);
console.log(`first request round-trip: ${firstReq.toFixed(1)} ms`);

const codes = await Promise.all(
  Array.from({ length: 500 }, () => Promise.resolve().then(() => (alloc.get("END", 2026) as any).last_number)),
);
const uniq = new Set(codes).size;
console.log(`500 concurrent code allocations -> ${uniq} unique (max ${Math.max(...codes)})`);

const t1 = performance.now();
const r = await (await fetch(`${base}/docs/50000`)).json();
console.log(`50k-row serialization: ${(performance.now() - t1).toFixed(0)} ms, ${r.items.length} rows`);

server.stop();
