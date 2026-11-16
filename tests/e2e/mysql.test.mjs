import assert from 'node:assert/strict';
import { loadEnvFile } from 'node:process';
import mariadb from 'mariadb';
import { EntitySchema } from 'typeorm';
import { buildMariaDbDataSource } from '@jeemce/typeorm-mariadb';

try {
	loadEnvFile('.env');
} catch (error) {
	if (error?.code !== 'ENOENT') throw error;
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
	name: 'TypeormMariadbIntegration',
	tableName,
	columns: {
		id: { type: 'bigint', primary: true, generated: 'increment' },
		name: { type: 'varchar', length: 128, nullable: false },
		amount: { type: 'double', nullable: true },
	},
});

const pool = mariadb.createPool({
	host: process.env.DB_HOST,
	port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
	user,
	password: process.env.DB_PASSWORD ?? process.env.DB_PASS ?? '',
	database,
	connectionLimit: 3,
});
let dataSource;

function pass(message) {
	console.log(`[PASS] ${message}`);
}

try {
	await pool.query(
		`CREATE TABLE \`${tableName}\` (\n  \`id\` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  \`name\` VARCHAR(128) NOT NULL,\n  \`amount\` DOUBLE NULL\n)`,
	);

	dataSource = buildMariaDbDataSource({
		pool,
		entities: [entity],
		synchronize: false,
	});
	await dataSource.initialize();

	const repository = dataSource.getRepository(entity);
	const saved = await repository.save(repository.create({ name: 'first', amount: 12.5 }));
	assert.equal(typeof saved.id, 'string');
	assert.equal(saved.name, 'first');
	assert.equal(saved.amount, 12.5);
	pass('Repository insert returns a JSON-safe generated id');

	const found = await repository.findOneBy({ name: 'first' });
	assert.ok(found);
	assert.equal(typeof found.id, 'string');
	assert.equal(found.amount, 12.5);
	pass('Repository read returns normalized values');

	await repository.update({ id: found.id }, { amount: 25 });
	const updated = await repository.findOneBy({ name: 'first' });
	assert.equal(updated.amount, 25);
	pass('Repository update works through the MariaDB driver');

	await dataSource.transaction(async (manager) => {
		await manager.getRepository(entity).save(
			manager.getRepository(entity).create({ name: 'transaction', amount: 1 }),
		);
	});
	assert.equal(await repository.countBy({ name: 'transaction' }), 1);
	pass('Transaction commit works');

	const raw = await dataSource.query(`SELECT id, amount FROM \`${tableName}\` ORDER BY id`);
	assert.ok(raw.length >= 2);
	assert.equal(typeof raw[0].id, 'string');
	JSON.stringify(raw);
	pass('Raw query results are JSON-safe');

	const queryRunner = dataSource.createQueryRunner();
	const stream = await queryRunner.stream(`SELECT id FROM \`${tableName}\` ORDER BY id`);
	const streamed = [];
	await new Promise((resolve, reject) => {
		stream.on('data', (row) => streamed.push(row));
		stream.on('end', resolve);
		stream.on('error', reject);
	});
	await queryRunner.release();
	assert.ok(streamed.length >= 2);
	assert.equal(typeof streamed[0].id, 'string');
	pass('Streaming results use the same normalization contract');

	await dataSource.destroy();
	dataSource = undefined;
	assert.equal(pool.closed, false);
	await pool.query('SELECT 1');
	pass('A caller-owned pool remains open after DataSource destroy');
} finally {
	if (dataSource?.isInitialized) await dataSource.destroy();
	if (!pool.closed) {
		await pool.query(`DROP TABLE IF EXISTS \`${tableName}\``);
		await pool.end();
	}
}

console.log('\nAll MySQL e2e tests passed.');
