// e2e/real/seed-db.cjs
// =============================================================================
// Seeds a LOCAL copy of the backend's database with what the admin portal's
// queues show, for the real-backend suite (e2e/real). Test infrastructure only.
//
//   SEED_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:<port>/postgres?sslmode=disable \
//   BACKEND_DIR=<a backend checkout with node_modules and a generated client> \
//     node e2e/real/seed-db.cjs
//
// It refuses any database that is not on this machine. It uses the backend's
// own generated Prisma client, so the rows have the shapes the server reads.
// Running it twice adds nothing: every row carries the marker below.
//
// What it adds (the demo seed's accounts are reused):
//   - two P2P trades in dispute (buyer demo-customer1, vendor demo-customer2)
//   - two pending withdrawals: one in USDC, one native GHS (amount 0, amountGhs)
//   - a pending KYC application (demo-customer3)
//   - a business awaiting KYB, with two documents (owner demo-customer4)
//   - an escrow in dispute, waiting for a ruling (payer demo-customer5)
//   - the control-plane tables (Staff & Access), which only a migration creates
//   - the seed marker: a business the suite reads back through the public
//     business route before it writes anything (e2e/real/lib/seedMarker.js),
//     so it never writes to a database this script did not seed
//
// On the local single-session database (local-stack/pglite-server.mjs) a new
// connection resets the session's prepared statements: run this while the
// backend is stopped, then start the backend.
// =============================================================================
'use strict';

const path = require('node:path');

const MARKER = 'Real E2E Seed';
// Read back by e2e/real/lib/seedMarker.js (SEED_MARKER); keep the two in step.
const SEED_MARKER = { bizId: 'BIZ-779999999', businessName: 'Real E2E Seed marker: local database only' };

function refuseUnlessLocal(url) {
  let host;
  try { host = new URL(url).hostname; } catch { host = ''; }
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to seed ${host || 'an unparseable URL'}: only a database on this machine.`);
  }
}

async function main() {
  const url = process.env.SEED_DATABASE_URL;
  const backend = process.env.BACKEND_DIR;
  if (!url || !backend) throw new Error('Set SEED_DATABASE_URL and BACKEND_DIR.');
  refuseUnlessLocal(url);

  const { PrismaClient, Prisma } = require(path.join(backend, 'node_modules', '@prisma', 'client'));
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const done = [];
  try {
    const user = async (email) => {
      const u = await prisma.user.findUnique({ where: { email } });
      if (!u) throw new Error(`The demo account ${email} is missing: seed the demo data first.`);
      return u;
    };
    const buyer = await user('demo-customer1@azm.azm');
    const vendor = await user('demo-customer2@azm.azm');
    const applicant = await user('demo-customer3@azm.azm');
    const owner = await user('demo-customer4@azm.azm');
    const payer = await user('demo-customer5@azm.azm');
    const payee = await user('demo-owner@azm.azm');

    // ── trade disputes ──────────────────────────────────────────────────────
    if (await prisma.trade.count({ where: { senderFiatName: MARKER } }) === 0) {
      const soon = new Date(Date.now() + 15 * 60_000);
      await prisma.trade.create({ data: {
        crypto: 'USDT', amountCrypto: new Prisma.Decimal('120.50'), amountFiat: new Prisma.Decimal('1807.50'), currency: 'GHS',
        type: 'BUY', rate: new Prisma.Decimal('15.00'), paymentMethod: 'MTN MoMo', status: 'DISPUTED', expiresAt: soon,
        senderFiatName: MARKER, userId: buyer.id, vendorId: vendor.id,
      } });
      await prisma.trade.create({ data: {
        crypto: 'USDT', amountCrypto: new Prisma.Decimal('48.00'), amountFiat: new Prisma.Decimal('720.00'), currency: 'GHS',
        type: 'SELL', rate: new Prisma.Decimal('15.00'), paymentMethod: 'Bank Transfer', status: 'DISPUTED', expiresAt: soon,
        senderFiatName: MARKER, userId: vendor.id, vendorId: buyer.id,
      } });
      done.push('2 disputed trades');
    }

    // ── pending withdrawals ─────────────────────────────────────────────────
    if (await prisma.withdrawal.count({ where: { destination: { startsWith: 'E2E-' } } }) === 0) {
      await prisma.withdrawal.create({ data: {
        amount: new Prisma.Decimal('250.00'), payoutMethod: 'CRYPTO', network: 'TRC20',
        destination: 'E2E-TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', status: 'PENDING', userId: buyer.id,
      } });
      await prisma.withdrawal.create({ data: {
        amount: new Prisma.Decimal('0'), amountGhs: new Prisma.Decimal('1500.00'), settlementCurrency: 'GHS_NATIVE',
        payoutMethod: 'BANK', destination: 'E2E-****4521', status: 'PENDING', userId: vendor.id,
      } });
      done.push('2 pending withdrawals (USDC, native GHS)');
    }

    // ── KYC application ─────────────────────────────────────────────────────
    if (applicant.kycStatus !== 'PENDING') {
      await prisma.user.update({ where: { id: applicant.id }, data: {
        kycStatus: 'PENDING', legalName: 'Yaw Darko Mensah', idType: 'GHANA_CARD', idNumber: 'GHA-723456789-1',
        idImageFront: 'https://example.invalid/kyc/front.jpg', idImageBack: 'https://example.invalid/kyc/back.jpg',
      } });
      done.push('1 pending KYC application');
    }

    // ── business awaiting KYB ───────────────────────────────────────────────
    let biz = await prisma.businessProfile.findFirst({ where: { businessName: 'Kente Loom Studio' } });
    if (!biz) {
      biz = await prisma.businessProfile.create({ data: {
        userId: owner.id, bizId: 'BIZ-770000001', businessName: 'Kente Loom Studio', kybStatus: 'PENDING',
      } });
      await prisma.businessVerificationDocument.create({ data: {
        businessProfileId: biz.id, documentType: 'BUSINESS_REGISTRATION_CERT', documentUrl: 'https://example.invalid/kyb/cert.pdf',
      } });
      await prisma.businessVerificationDocument.create({ data: {
        businessProfileId: biz.id, documentType: 'DIRECTOR_ID_FRONT', documentUrl: 'https://example.invalid/kyb/id.jpg',
      } });
      done.push('1 business awaiting KYB');
    }

    // ── escrow dispute ──────────────────────────────────────────────────────
    let ticket = await prisma.ticket.findFirst({ where: { name: 'E2E kente order escrow' } });
    if (!ticket) {
      ticket = await prisma.ticket.create({ data: {
        creatorId: payer.id, counterpartyId: payee.id, name: 'E2E kente order escrow', type: 'ESCROW',
        targetAmount: new Prisma.Decimal('85.00'), targetCurrency: 'USDC',
      } });
      const escrow = await prisma.smartEscrow.create({ data: {
        ticketId: ticket.id, payerId: payer.id, payeeId: payee.id, amountUsdc: new Prisma.Decimal('85.00'),
        status: 'DISPUTED', fundedAt: new Date(), deliveryTerms: 'Two kente stoles by Friday',
      } });
      await prisma.escrowDispute.create({ data: {
        escrowId: escrow.id, raisedById: payer.id, reason: 'The stoles never arrived and the seller stopped answering.',
      } });
      done.push('1 escrow dispute');
    }

    // ── control-plane tables ────────────────────────────────────────────────
    // Created in production by this migration alone (not by `prisma db push`,
    // which builds local and CI databases). Applied as the backend's own
    // __tests__/admin-control-plane-integrity.test.js applies it: statement by
    // statement, tolerating "already exists".
    const exists = await prisma.$queryRawUnsafe(`SELECT to_regclass('"ControlPermission"')::text AS t`);
    if (!exists[0] || !exists[0].t) {
      const fs = require('node:fs');
      const ddl = fs.readFileSync(path.join(backend, 'prisma', 'migrations', '20260828040000_control_plane_staff_access', 'migration.sql'), 'utf8');
      const tolerable = new Set(['42P07', '42710', '42P06', '42701', '23505', '42P16']);
      const statements = ddl.replace(/^\s*--.*$/gm, '').split(/;\s*(?:\n|$)/).map((st) => st.trim()).filter(Boolean);
      for (const st of statements) {
        try {
          await prisma.$executeRawUnsafe(st);
        } catch (err) {
          const code = err && err.meta && err.meta.code;
          if (!tolerable.has(code)) throw err;
        }
      }
      done.push('control-plane tables (migration 20260828040000)');
    }

    // ── the seed marker ─────────────────────────────────────────────────────
    // Written last, so a seed that stopped half way leaves no marker and the
    // suite refuses to run against it.
    if (!(await prisma.businessProfile.findUnique({ where: { bizId: SEED_MARKER.bizId } }))) {
      await prisma.businessProfile.create({ data: {
        userId: owner.id, bizId: SEED_MARKER.bizId, businessName: SEED_MARKER.businessName,
      } });
      done.push('the seed marker');
    }

    console.log(done.length ? `Seeded: ${done.join('; ')}.` : 'Already seeded: nothing added.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
