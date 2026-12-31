import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {calculateOrderTotal} from '../src/pricing.js';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
    server.on('error', reject);
  });
}

function formatDayOffset(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function startTestServer(dbPathOverride) {
  const tempDir = mkdtempSync(join(tmpdir(), 'laundry-express-test-'));
  const dbPath = dbPathOverride || join(tempDir, 'shop.db');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const proc = spawn(process.execPath, [join(rootDir, 'server.js')], {
    cwd: rootDir,
    env: {...process.env, PORT: String(port), DB_PATH: dbPath},
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  proc.stdout.on('data', (chunk) => {
    stdout += String(chunk);
  });
  proc.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Server failed to start within 5s. stderr: ${stderr}`));
    }, 5000);
    proc.stdout.on('data', () => {
      if (stdout.includes('Dang chay o')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited early with code ${code}. stderr: ${stderr}`));
    });
  });

  return {
    baseUrl,
    dbPath,
    async close() {
      proc.kill();
      await new Promise((resolve) => proc.on('exit', resolve));
      if (!dbPathOverride) {
        try {
          rmSync(tempDir, {recursive: true, force: true});
        } catch {}
      }
    },
  };
}

async function createOrder(baseUrl, payload) {
  const response = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return {status: response.status, data: await response.json()};
}

describe('Shared pricing calculator for express laundry', () => {
  it('calculates express surcharge after discount when applicable', () => {
    assert.equal(calculateOrderTotal('wash_dry', 3, true), 78000);
    assert.equal(calculateOrderTotal('wash_dry', 5, true), 117000);
    assert.equal(calculateOrderTotal('wash', 5, true), 87750);
    assert.equal(calculateOrderTotal('wash_iron', 5, true), 175500);
    assert.equal(calculateOrderTotal('wash_dry', 5, false), 90000);
    assert.equal(calculateOrderTotal('wash_dry', 3, false), 60000);
  });

  it('returns 0 for empty, invalid weight, or unknown service', () => {
    assert.equal(calculateOrderTotal('wash_dry', '', true), 0);
    assert.equal(calculateOrderTotal('wash_dry', 0, false), 0);
    assert.equal(calculateOrderTotal('wash_dry', -2, true), 0);
    assert.equal(calculateOrderTotal('unknown', 5, true), 0);
  });
});

describe('Express laundry API and backward-compatible migration', () => {
  it('creates express orders with +30% surcharge and same-day pickup', async () => {
    const srv = await startTestServer();
    try {
      const today = formatDayOffset(0);

      const threeKg = await createOrder(srv.baseUrl, {
        customer: 'Anh Minh',
        phone: '0901000555',
        service: 'wash_dry',
        weight: 3,
        express: true,
      });
      assert.equal(threeKg.status, 201);
      assert.equal(threeKg.data.total, 78000);
      assert.equal(threeKg.data.express, true);
      assert.equal(threeKg.data.pickupDate, threeKg.data.receivedDate);
      assert.equal(threeKg.data.pickupDate, today);

      const fiveKg = await createOrder(srv.baseUrl, {
        customer: 'Chị Lan',
        phone: '0901000666',
        service: 'wash_dry',
        weight: 5,
        express: true,
      });
      assert.equal(fiveKg.status, 201);
      assert.equal(fiveKg.data.total, 117000);
      assert.equal(fiveKg.data.express, true);
      assert.equal(fiveKg.data.pickupDate, fiveKg.data.receivedDate);

      // Status transition keeps express flag intact
      const moveRes = await fetch(`${srv.baseUrl}/api/orders/${fiveKg.data.id}/status`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({status: 'washing'}),
      });
      assert.equal(moveRes.status, 200);
      const moved = await moveRes.json();
      assert.equal(moved.status, 'washing');
      assert.equal(moved.express, true);
    } finally {
      await srv.close();
    }
  });

  it('defaults express to false and keeps +2 days pickup for normal orders', async () => {
    const srv = await startTestServer();
    try {
      const twoDaysLater = formatDayOffset(2);

      const explicitFalse = await createOrder(srv.baseUrl, {
        customer: 'Khách Thường 1',
        phone: '0901000701',
        service: 'wash_dry',
        weight: 3,
        express: false,
      });
      assert.equal(explicitFalse.status, 201);
      assert.equal(explicitFalse.data.total, 60000);
      assert.equal(explicitFalse.data.express, false);
      assert.equal(explicitFalse.data.pickupDate, twoDaysLater);

      const omitted = await createOrder(srv.baseUrl, {
        customer: 'Khách Thường 2',
        phone: '0901000702',
        service: 'wash_dry',
        weight: 5,
      });
      assert.equal(omitted.status, 201);
      assert.equal(omitted.data.total, 90000);
      assert.equal(omitted.data.express, false);
      assert.equal(omitted.data.pickupDate, twoDaysLater);
    } finally {
      await srv.close();
    }
  });

  it('rejects non-boolean express values with 400', async () => {
    const srv = await startTestServer();
    try {
      const badString = await createOrder(srv.baseUrl, {
        customer: 'Khách Lỗi',
        phone: '0901000703',
        service: 'wash_dry',
        weight: 3,
        express: 'false',
      });
      assert.equal(badString.status, 400);

      const badNumber = await createOrder(srv.baseUrl, {
        customer: 'Khách Lỗi',
        phone: '0901000704',
        service: 'wash_dry',
        weight: 3,
        express: 1,
      });
      assert.equal(badNumber.status, 400);
    } finally {
      await srv.close();
    }
  });

  it('migrates legacy 10-column SQLite database without losing old orders or changing prices', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'laundry-legacy-db-'));
    const legacyDbPath = join(tempDir, 'legacy-shop.db');
    const legacyDb = new DatabaseSync(legacyDbPath);
    legacyDb.exec(`CREATE TABLE orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer TEXT, phone TEXT, service TEXT, weight REAL, total INTEGER,
      status TEXT, received_date TEXT, pickup_date TEXT, delivered_date TEXT
    )`);
    const ins = legacyDb.prepare(
      'INSERT INTO orders (customer,phone,service,weight,total,status,received_date,pickup_date,delivered_date) VALUES (?,?,?,?,?,?,?,?,?)'
    );
    ins.run('Bác Tâm', '0901000333', 'wash_dry', 7, 126000, 'washing', '2026-04-17', '2026-04-19', null);
    ins.run('Chị Hạnh', '0901000444', 'wash_dry', 5, 100000, 'received', '2026-04-18', '2026-04-20', null);
    legacyDb.close();

    const srv = await startTestServer(legacyDbPath);
    try {
      const listRes = await fetch(`${srv.baseUrl}/api/orders`);
      assert.equal(listRes.status, 200);
      const oldOrders = await listRes.json();
      assert.equal(oldOrders.length, 2);

      const chiHanh = oldOrders.find((o) => o.customer === 'Chị Hạnh');
      const bacTam = oldOrders.find((o) => o.customer === 'Bác Tâm');
      assert.equal(chiHanh.total, 100000);
      assert.equal(chiHanh.pickupDate, '2026-04-20');
      assert.equal(chiHanh.express, false);
      assert.equal(bacTam.total, 126000);
      assert.equal(bacTam.pickupDate, '2026-04-19');
      assert.equal(bacTam.express, false);

      // Adding a new express order succeeds on migrated DB
      const newExpress = await createOrder(srv.baseUrl, {
        customer: 'Khách Mới Gấp',
        phone: '0901000888',
        service: 'wash_dry',
        weight: 5,
        express: true,
      });
      assert.equal(newExpress.status, 201);
      assert.equal(newExpress.data.total, 117000);
      assert.equal(newExpress.data.express, true);

      // Updating status of legacy order preserves original total and express: false
      const moveOldRes = await fetch(`${srv.baseUrl}/api/orders/${chiHanh.id}/status`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({status: 'washing'}),
      });
      assert.equal(moveOldRes.status, 200);
      const movedOld = await moveOldRes.json();
      assert.equal(movedOld.total, 100000);
      assert.equal(movedOld.express, false);
      assert.equal(movedOld.status, 'washing');
    } finally {
      await srv.close();
      try {
        rmSync(tempDir, {recursive: true, force: true});
      } catch {}
    }
  });
});
