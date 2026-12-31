import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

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

async function startTestServer() {
  const tempDir = mkdtempSync(join(tmpdir(), 'laundry-orders-test-'));
  const dbPath = join(tempDir, 'shop.db');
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
    async close() {
      proc.kill();
      await new Promise((resolve) => proc.on('exit', resolve));
      try {
        rmSync(tempDir, {recursive: true, force: true});
      } catch {}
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

describe('Orders API and Bug #7 discount boundary', () => {
  it('applies 10% discount for 5 kg wash_dry (Bug #7 reproduction)', async () => {
    const srv = await startTestServer();
    try {
      const {status, data} = await createOrder(srv.baseUrl, {
        customer: 'Chị Hạnh',
        phone: '0901000999',
        service: 'wash_dry',
        weight: 5,
      });
      assert.equal(status, 201);
      assert.equal(data.total, 90000);
    } finally {
      await srv.close();
    }
  });

  it('applies 10% discount at exact 5 kg boundary for wash and wash_iron', async () => {
    const srv = await startTestServer();
    try {
      const wash = await createOrder(srv.baseUrl, {
        customer: 'Khách Giặt',
        phone: '0901000101',
        service: 'wash',
        weight: 5,
      });
      assert.equal(wash.status, 201);
      assert.equal(wash.data.total, 67500);

      const washIron = await createOrder(srv.baseUrl, {
        customer: 'Khách Giặt Ủi',
        phone: '0901000102',
        service: 'wash_iron',
        weight: 5,
      });
      assert.equal(washIron.status, 201);
      assert.equal(washIron.data.total, 135000);
    } finally {
      await srv.close();
    }
  });

  it('does not apply discount below 5 kg', async () => {
    const srv = await startTestServer();
    try {
      const almostFive = await createOrder(srv.baseUrl, {
        customer: 'Khách 4.9kg',
        phone: '0901000103',
        service: 'wash_dry',
        weight: 4.9,
      });
      assert.equal(almostFive.status, 201);
      assert.equal(almostFive.data.total, 98000);

      const threeKg = await createOrder(srv.baseUrl, {
        customer: 'Khách 3kg',
        phone: '0901000104',
        service: 'wash',
        weight: 3,
      });
      assert.equal(threeKg.status, 201);
      assert.equal(threeKg.data.total, 45000);
    } finally {
      await srv.close();
    }
  });

  it('applies 10% discount above 5 kg', async () => {
    const srv = await startTestServer();
    try {
      const sevenKg = await createOrder(srv.baseUrl, {
        customer: 'Khách 7kg',
        phone: '0901000105',
        service: 'wash_dry',
        weight: 7,
      });
      assert.equal(sevenKg.status, 201);
      assert.equal(sevenKg.data.total, 126000);

      const fivePointOneKg = await createOrder(srv.baseUrl, {
        customer: 'Khách 5.1kg',
        phone: '0901000106',
        service: 'wash_dry',
        weight: 5.1,
      });
      assert.equal(fivePointOneKg.status, 201);
      assert.equal(fivePointOneKg.data.total, 91800);
    } finally {
      await srv.close();
    }
  });

  it('validates invalid order inputs with 400', async () => {
    const srv = await startTestServer();
    try {
      const noCustomer = await createOrder(srv.baseUrl, {
        customer: '  ',
        phone: '0901000107',
        service: 'wash',
        weight: 2,
      });
      assert.equal(noCustomer.status, 400);

      const badPhone = await createOrder(srv.baseUrl, {
        customer: 'Khách A',
        phone: '12345',
        service: 'wash',
        weight: 2,
      });
      assert.equal(badPhone.status, 400);

      const badService = await createOrder(srv.baseUrl, {
        customer: 'Khách B',
        phone: '0901000108',
        service: 'dry_clean',
        weight: 2,
      });
      assert.equal(badService.status, 400);

      const badWeight = await createOrder(srv.baseUrl, {
        customer: 'Khách C',
        phone: '0901000109',
        service: 'wash',
        weight: 0,
      });
      assert.equal(badWeight.status, 400);
    } finally {
      await srv.close();
    }
  });

  it('supports filtering, status transitions, cancellation, and daily report', async () => {
    const srv = await startTestServer();
    try {
      // Seeded orders include Chị Hạnh (received), Bác Tâm (washing), Chị Mai (ready), Anh Dũng (delivered)
      const listRes = await fetch(`${srv.baseUrl}/api/orders?q=Mai&status=ready`);
      assert.equal(listRes.status, 200);
      const filtered = await listRes.json();
      assert.equal(filtered.length, 1);
      assert.equal(filtered[0].customer, 'Chị Mai');

      const created = await createOrder(srv.baseUrl, {
        customer: 'Khách Luồng',
        phone: '0901000200',
        service: 'wash',
        weight: 2,
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.status, 'received');

      // Invalid transition: received -> delivered
      const badTransition = await fetch(`${srv.baseUrl}/api/orders/${created.data.id}/status`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({status: 'delivered'}),
      });
      assert.equal(badTransition.status, 409);

      // Valid flow: received -> washing -> ready -> delivered
      for (const nextStatus of ['washing', 'ready', 'delivered']) {
        const res = await fetch(`${srv.baseUrl}/api/orders/${created.data.id}/status`, {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({status: nextStatus}),
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.status, nextStatus);
      }

      // Report reflects both seeded delivered order (45000) and new delivered order (30000)
      const reportRes = await fetch(`${srv.baseUrl}/api/report`);
      assert.equal(reportRes.status, 200);
      const report = await reportRes.json();
      assert.equal(report.count, 2);
      assert.equal(report.revenue, 75000);

      // Cancel flow from received
      const toCancel = await createOrder(srv.baseUrl, {
        customer: 'Khách Huỷ',
        phone: '0901000201',
        service: 'wash',
        weight: 1,
      });
      const cancelRes = await fetch(`${srv.baseUrl}/api/orders/${toCancel.data.id}/status`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({status: 'cancelled'}),
      });
      assert.equal(cancelRes.status, 200);
      assert.equal((await cancelRes.json()).status, 'cancelled');
    } finally {
      await srv.close();
    }
  });
});
