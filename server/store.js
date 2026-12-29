import mysql from 'mysql2/promise';

/** Used when no database is configured. History is lost on restart. */
export function memoryStore() {
  const runs = new Map();
  const events = new Map();
  const images = new Map();
  let lessons = [];
  const reviews = new Map();
  const newest = (list) => list.sort((a, b) => b.at - a.at);
  return {
    kind: 'memory',
    async init() {},
    async flush() {},
    async ping() {},
    saveRun({ seed, ...run }) { runs.set(run.id, structuredClone(run)); },
    addEvent(id, event) { events.set(id, [...(events.get(id) ?? []), event]); },
    saveAd() {},
    async saveImage(runId, adId, image) { images.set(`${runId}:${adId}`, image); },
    async getImage(runId, adId) { return images.get(`${runId}:${adId}`) ?? null; },
    async getRun(id) { return runs.get(id) ?? null; },
    async getEvents(id, after = 0) { return (events.get(id) ?? []).filter((e) => e.seq > after); },
    async listRuns() { return [...runs.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 100); },
    async countRunsSince(time) { return [...runs.values()].filter((r) => r.startedAt >= time).length; },
    saveLessons(list) { lessons = [...lessons, ...list]; },
    async listLessons(market) { return lessons.filter((l) => !market || l.market === market).sort((a, b) => b.at - a.at); },
    async saveReview(r) { reviews.set(`${r.runId}:${r.target}`, r); },
    async deleteReview(runId, target) { reviews.delete(`${runId}:${target}`); },
    async getReviews(runId) { return newest([...reviews.values()].filter((r) => r.runId === runId)); },
    async listReviews(market) { return newest([...reviews.values()].filter((r) => !market || r.market === market)); },
  };
}

const TABLES = [
  `CREATE TABLE IF NOT EXISTS runs (
    id CHAR(36) PRIMARY KEY, status VARCHAR(20) NOT NULL, market VARCHAR(20) NOT NULL, seed BIGINT NOT NULL,
    brief JSON NOT NULL, view JSON NOT NULL, started_at BIGINT NOT NULL, ended_at BIGINT NULL, INDEX (started_at))`,
  `CREATE TABLE IF NOT EXISTS events (
    run_id CHAR(36) NOT NULL, seq INT NOT NULL, type VARCHAR(20) NOT NULL, agent VARCHAR(20) NOT NULL,
    content JSON NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (run_id, seq))`,
  `CREATE TABLE IF NOT EXISTS ads (
    run_id CHAR(36) NOT NULL, id VARCHAR(40) NOT NULL, round INT NOT NULL, style VARCHAR(20) NOT NULL, product VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL, copy JSON NOT NULL, PRIMARY KEY (run_id, id))`,
  `CREATE TABLE IF NOT EXISTS ad_images (
    run_id CHAR(36) NOT NULL, ad_id VARCHAR(40) NOT NULL, type VARCHAR(20) NOT NULL, bytes MEDIUMBLOB NOT NULL, PRIMARY KEY (run_id, ad_id))`,
  `CREATE TABLE IF NOT EXISTS ad_days (
    run_id CHAR(36) NOT NULL, ad_id VARCHAR(40) NOT NULL, day INT NOT NULL, spend INT NOT NULL, impressions INT NOT NULL,
    clicks INT NOT NULL, purchases INT NOT NULL, value INT NOT NULL, PRIMARY KEY (run_id, ad_id, day))`,
  `CREATE TABLE IF NOT EXISTS lessons (
    id CHAR(36) PRIMARY KEY, run_id CHAR(36) NOT NULL, market VARCHAR(20) NOT NULL, content JSON NOT NULL, at BIGINT NOT NULL, INDEX (market, at))`,
  `CREATE TABLE IF NOT EXISTS founder_reviews (
    run_id CHAR(36) NOT NULL, target VARCHAR(64) NOT NULL, market VARCHAR(20) NOT NULL, content JSON NOT NULL, at BIGINT NOT NULL,
    PRIMARY KEY (run_id, target), INDEX (market, at))`,
];

export function mysqlStore(url, { tls = true } = {}) {
  // Fetching the server's key without TLS is only safe when the traffic never leaves this machine.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  const pool = mysql.createPool({
    uri: url, connectionLimit: 5, charset: 'utf8mb4', connectTimeout: 10000, allowPublicKeyRetrieval: local,
    ...(local || !tls ? {} : { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true, verifyIdentity: true } }),
  });
  // Writes run one after another, so the engine never waits for the database and order is kept.
  let queue = Promise.resolve();
  const write = (build) => {
    queue = queue.then(async () => {
      const [sql, values] = build();
      for (const delay of [300, 1500, 4000, null]) {
        try {
          await pool.query(sql, values);
          return;
        } catch (error) {
          if (delay === null) { console.error(`[db] write failed: ${error.message}`); return; }
          await new Promise((resolve) => { setTimeout(resolve, delay); });
        }
      }
    });
  };
  const later = (sql, values) => write(() => [sql, values]);
  // A run is saved many times a second at busy moments. Only the newest state needs writing.
  const waiting = new Map();
  const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  const toRun = (row) => {
    const run = { ...json(row.view), id: row.id, brief: json(row.brief), startedAt: Number(row.started_at), endedAt: row.ended_at ? Number(row.ended_at) : null, status: row.status };
    if (run.status !== 'interrupted') return run;
    // Cut off mid-step, so nothing in it is still working, waiting or loading.
    run.question = null;
    run.error = null;
    for (const member of Object.values(run.team)) if (['working', 'waiting'].includes(member.status)) member.status = 'idle';
    for (const ad of run.ads) if (ad.image === 'pending') ad.image = 'fallback';
    return run;
  };

  return {
    kind: 'mysql',
    async init() {
      for (const sql of TABLES) await pool.query(sql);
      // This process has just started, so any run still marked active was cut off.
      const [rows] = await pool.query("SELECT id FROM runs WHERE status IN ('running', 'paused')");
      for (const { id } of rows) await pool.query("UPDATE runs SET status = 'interrupted', ended_at = ? WHERE id = ?", [Date.now(), id]);
    },
    async ping() { await pool.query('SELECT 1'); },
    async flush() { await queue; },
    async close() { await queue; await pool.end(); },
    saveRun(run) {
      const first = !waiting.has(run.id);
      waiting.set(run.id, run);
      if (!first) return;
      write(() => {
        const { id, brief, seed, startedAt, endedAt, ...view } = waiting.get(run.id);
        waiting.delete(run.id);
        return [
          `INSERT INTO runs (id, status, market, seed, brief, view, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), view = VALUES(view), ended_at = VALUES(ended_at)`,
          [id, view.status, brief.market, seed, JSON.stringify(brief), JSON.stringify(view), startedAt, endedAt],
        ];
      });
    },
    addEvent(id, event) {
      later('INSERT INTO events (run_id, seq, type, agent, content, at) VALUES (?, ?, ?, ?, ?, ?)', [id, event.seq, event.type, event.agent, JSON.stringify(event), event.at]);
    },
    saveAd(runId, ad) {
      const copy = { headline: ad.headline, text: ad.text, audience: ad.audience, scene: ad.scene, reason: ad.reason };
      later('REPLACE INTO ads (run_id, id, round, style, product, status, copy) VALUES (?, ?, ?, ?, ?, ?, ?)', [runId, ad.id, ad.round, ad.style, ad.product, ad.status, JSON.stringify(copy)]);
      if (ad.days.length) {
        later('REPLACE INTO ad_days (run_id, ad_id, day, spend, impressions, clicks, purchases, value) VALUES ?', [ad.days.map((d) => [runId, ad.id, d.day, d.spend, d.impressions, d.clicks, d.purchases, d.value])]);
      }
    },
    async saveImage(runId, adId, { type, bytes }) {
      await pool.query('REPLACE INTO ad_images (run_id, ad_id, type, bytes) VALUES (?, ?, ?, ?)', [runId, adId, type, bytes]);
    },
    async getImage(runId, adId) {
      const [rows] = await pool.query('SELECT type, bytes FROM ad_images WHERE run_id = ? AND ad_id = ?', [runId, adId]);
      return rows[0] ?? null;
    },
    async getRun(id) {
      const [rows] = await pool.query('SELECT * FROM runs WHERE id = ?', [id]);
      return rows[0] ? toRun(rows[0]) : null;
    },
    async getEvents(id, after = 0) {
      const [rows] = await pool.query('SELECT content FROM events WHERE run_id = ? AND seq > ? ORDER BY seq', [id, after]);
      return rows.map((r) => json(r.content));
    },
    async listRuns() {
      const [rows] = await pool.query('SELECT * FROM runs ORDER BY started_at DESC LIMIT 100');
      return rows.map(toRun);
    },
    async countRunsSince(time) {
      const [rows] = await pool.query('SELECT COUNT(*) AS n FROM runs WHERE started_at >= ?', [time]);
      return Number(rows[0].n);
    },
    saveLessons(list) {
      for (const l of list) later('REPLACE INTO lessons (id, run_id, market, content, at) VALUES (?, ?, ?, ?, ?)', [l.id, l.runId, l.market, JSON.stringify(l), l.at]);
    },
    async listLessons(market) {
      const [rows] = market
        ? await pool.query('SELECT content FROM lessons WHERE market = ? ORDER BY at DESC LIMIT 200', [market])
        : await pool.query('SELECT content FROM lessons ORDER BY at DESC LIMIT 200');
      return rows.map((r) => json(r.content));
    },
    // Not queued like the engine's writes: the founder is waiting and must be told if it was not saved.
    async saveReview(r) {
      await pool.query('REPLACE INTO founder_reviews (run_id, target, market, content, at) VALUES (?, ?, ?, ?, ?)', [r.runId, r.target, r.market, JSON.stringify(r), r.at]);
    },
    async deleteReview(runId, target) { await pool.query('DELETE FROM founder_reviews WHERE run_id = ? AND target = ?', [runId, target]); },
    async getReviews(runId) {
      const [rows] = await pool.query('SELECT content FROM founder_reviews WHERE run_id = ? ORDER BY at DESC', [runId]);
      return rows.map((r) => json(r.content));
    },
    async listReviews(market) {
      const [rows] = market
        ? await pool.query('SELECT content FROM founder_reviews WHERE market = ? ORDER BY at DESC', [market])
        : await pool.query('SELECT content FROM founder_reviews ORDER BY at DESC');
      return rows.map((r) => json(r.content));
    },
  };
}
