import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import mariadb from 'mariadb';
import { EntitySchema } from 'typeorm';
import {
	buildMariaDbDataSource,
	createMariaDbDataSource,
	normalizeResult,
	normalizeValue,
} from '@jeemce/typeorm-mariadb';

const packageRoot = fileURLToPath(new URL('../../', import.meta.url));
const envPath = path.join(packageRoot, '.env');

if (existsSync(envPath)) {
	loadEnvFile(envPath);
}

const database = process.env.DB_NAME ?? process.env.DB_DATABASE;
const user = process.env.DB_USERNAME ?? process.env.DB_USER;

if (!process.env.DB_HOST || !user || !database) {
	throw new Error(
		'Missing DB_HOST, DB_USERNAME (or DB_USER), and DB_NAME (or DB_DATABASE) environment variables.',
	);
}

const tableName = `typeorm_mariadb_test_${process.pid}_${Date.now()}`;
const entity = new EntitySchema({
	name: 'TypeormMariadbE2E',
	tableName,
	columns: {
		id: { type: 'bigint', primary: true, generated: 'increment' },
		name: { type: 'varchar', length: 128, nullable: false },
		amount: { type: 'double', nullable: true },
	},
});
const dbConfig = {
	host: process.env.DB_HOST,
	port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
	user,
	password: process.env.DB_PASSWORD ?? process.env.DB_PASS ?? '',
	database,
};
const pool = mariadb.createPool({
	...dbConfig,
	connectionLimit: 3,
});
let dataSource;

function pass(message) {
	console.log(`[PASS] ${message}`);
}

async function createTable() {
	await pool.query(
		`CREATE TABLE \`${tableName}\` (\n  \`id\` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  \`name\` VARCHAR(128) NOT NULL,\n  \`amount\` DOUBLE NULL\n)`,
	);
}

async function testDriverAndNormalization(dataSource) {
	assert.equal(dataSource.driver.constructor.name, 'MariaDbConnectorDriver');
	assert.equal(dataSource.options.type, 'mariadb');

	const normalized = normalizeValue({ id: 9007199254740993n, nested: [1n] });
	assert.equal(normalized.id, '9007199254740993');
	assert.equal(normalized.nested[0], '1');

	const packet = normalizeResult({ affectedRows: 1, insertId: '42', warningStatus: 0 });
	assert.equal(packet.insertId, 42);
	pass('Driver installation and result normalization work');
}

async function testRepositoryCrud(repository) {
	const saved = await repository.save(repository.create({ name: 'first', amount: 12.5 }));
	assert.equal(typeof saved.id, 'string');
	assert.equal(saved.name, 'first');
	assert.equal(saved.amount, 12.5);

	const found = await repository.findOneBy({ name: 'first' });
	assert.ok(found);
	assert.equal(typeof found.id, 'string');
	assert.equal(found.amount, 12.5);
	JSON.stringify(found);

	await repository.update({ id: found.id }, { amount: 25 });
	const updated = await repository.findOneBy({ name: 'first' });
	assert.equal(updated.amount, 25);
	pass('Repository insert, read, and update work');
}

async function testPagination(repository) {
	for (const name of ['page-a', 'page-b', 'page-c']) {
		await repository.save(repository.create({ name, amount: 1 }));
	}

	const [rows, count] = await repository.findAndCount({
		take: 2,
		order: { id: 'ASC' },
	});
	assert.equal(rows.length, 2);
	assert.equal(Number(count), Number(await repository.count()));
	pass('Pagination returns the TypeORM tuple shape');
}

async function testQueryBuilder(repository) {
	const [rows, count] = await repository
		.createQueryBuilder('e')
		.select(['e.id', 'e.name'])
		.orderBy('e.id', 'ASC')
		.take(2)
		.getManyAndCount();
	assert.equal(rows.length, 2);
	assert.ok(Number(count) > 0);
	assert.equal(typeof rows[0].id, 'string');

	const rawRows = await repository
		.createQueryBuilder('e')
		.select(['e.id', 'e.name'])
		.orderBy('e.id', 'ASC')
		.take(2)
		.getRawMany();
	assert.ok(rawRows.length > 0);
	const rawIdKey = Object.keys(rawRows[0]).find((key) => key.endsWith('id'));
	assert.ok(rawIdKey);
	assert.equal(typeof rawRows[0][rawIdKey], 'string');

	const rawCount = await repository.createQueryBuilder('e').select('COUNT(*)', 'count').getRawOne();
	assert.ok(Number(rawCount.count) > 0);

	const name = `query-builder-${Date.now()}`;
	const insert = await repository
		.createQueryBuilder()
		.insert()
		.into(entity)
		.values({ name, amount: 3 })
		.execute();
	assert.ok(Number(insert.identifiers?.[0]?.id) > 0);

	const update = await repository
		.createQueryBuilder()
		.update(entity)
		.set({ amount: 4 })
		.where('name = :name', { name })
		.execute();
	assert.equal(Number(update.affected), 1);

	const remove = await repository
		.createQueryBuilder()
		.delete()
		.from(entity)
		.where('name = :name', { name })
		.execute();
	assert.equal(Number(remove.affected), 1);
	pass('QueryBuilder select, aggregate, insert, update, and delete work');
}

async function testTransactions(repository) {
	await repository.save(repository.create({ name: 'before-transaction', amount: 1 }));

	await dataSource.transaction(async (manager) => {
		await manager.getRepository(entity).save(
			manager.getRepository(entity).create({ name: 'committed', amount: 2 }),
		);
	});
	assert.equal(await repository.countBy({ name: 'committed' }), 1);

	await assert.rejects(
		dataSource.transaction(async (manager) => {
			await manager.getRepository(entity).save(
				manager.getRepository(entity).create({ name: 'rolled-back', amount: 3 }),
			);
			throw new Error('rollback test');
		}),
		/rollback test/,
	);
	assert.equal(await repository.countBy({ name: 'rolled-back' }), 0);
	pass('Transaction commit and rollback work');
}

async function testStreaming(dataSource) {
	const queryRunner = dataSource.createQueryRunner();
	const stream = await queryRunner.stream(`SELECT id FROM \`${tableName}\` ORDER BY id`);
	const rows = [];
	await new Promise((resolve, reject) => {
		stream.on('data', (row) => rows.push(row));
		stream.on('end', resolve);
		stream.on('error', reject);
	});
	assert.ok(rows.length > 0);
	assert.equal(typeof rows[0].id, 'string');

	const failing = await queryRunner.stream('SELECT * FROM `table_that_does_not_exist`');
	const streamError = await new Promise((resolve) => {
		failing.on('data', () => {});
		failing.on('error', resolve);
		failing.on('end', () => resolve(null));
	});
	assert.ok(streamError);
	await queryRunner.release();
	pass('Streaming results and stream errors are forwarded correctly');
}

async function testDuplicateError(repository) {
	const id = String(Date.now() * 1000 + Math.floor(Math.random() * 1000));
	const insert = () =>
		repository
			.createQueryBuilder()
			.insert()
			.into(entity)
			.values({ id, name: `duplicate-${id}`, amount: 1 })
			.execute();

	await insert();
	let caught;
	try {
		await insert();
	} catch (error) {
		caught = error;
	}
	assert.ok(caught);
	const driverError = caught.driverError ?? caught;
	assert.ok(
		driverError.code === 'ER_DUP_ENTRY' || Number(driverError.errno) === 1062,
		`Unexpected duplicate error: ${driverError.code ?? driverError.errno}`,
	);
	pass('Duplicate key errors preserve MariaDB error codes');
}

async function testRawAndSharedPool(repository) {
	const raw = await dataSource.query(`SELECT id, amount FROM \`${tableName}\` ORDER BY id`);
	assert.ok(raw.length > 0);
	assert.equal(typeof raw[0].id, 'string');
	JSON.stringify(raw);

	const viaRepository = await repository.query(`SELECT COUNT(*) AS count FROM \`${tableName}\``);
	const viaPool = await pool.query(`SELECT COUNT(*) AS count FROM \`${tableName}\``);
	assert.equal(Number(viaRepository[0].count), Number(viaPool[0].count));
	pass('Raw queries work and share the caller pool');
}

async function testOwnedPool() {
	const ownedDataSource = await createMariaDbDataSource({
		...dbConfig,
		username: dbConfig.user,
		entities: [entity],
		synchronize: false,
	});
	try {
		const rows = await ownedDataSource.query(`SELECT COUNT(*) AS count FROM \`${tableName}\``);
		assert.ok(Number(rows[0].count) > 0);
	} finally {
		await ownedDataSource.destroy();
	}
	assert.equal(ownedDataSource.driver.pool, undefined);
	pass('Owned pools initialize, query, and close');
}

const watchdog = setTimeout(() => {
	console.error('[FAIL] e2e watchdog timeout — test hung');
	process.exit(1);
}, 120_000);
watchdog.unref();

try {
	await createTable();

	dataSource = buildMariaDbDataSource({
		pool,
		entities: [entity],
		synchronize: false,
	});
	await dataSource.initialize();
	const repository = dataSource.getRepository(entity);

	await testDriverAndNormalization(dataSource);
	await testRepositoryCrud(repository);
	await testPagination(repository);
	await testQueryBuilder(repository);
	await testTransactions(repository);
	await testStreaming(dataSource);
	await testDuplicateError(repository);
	await testRawAndSharedPool(repository);
	await testOwnedPool();

	await dataSource.destroy();
	dataSource = undefined;
	assert.equal(pool.closed, false);
	await pool.query('SELECT 1');
	pass('A caller-owned pool remains open after DataSource destroy');
} finally {
	clearTimeout(watchdog);
	if (dataSource?.isInitialized) await dataSource.destroy();
	if (!pool.closed) {
		try {
			await pool.query(`DROP TABLE IF EXISTS \`${tableName}\``);
		} finally {
			await pool.end();
		}
	}
}

console.log('\nAll MySQL e2e tests passed.');
