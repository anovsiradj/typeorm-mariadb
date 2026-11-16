import {
	MariaDbConnectorDataSource,
	MariaDbConnectorDriver,
	MariaDbConnectorQueryRunner,
	buildMariaDbDataSource,
	createMariaDbDataSource,
	normalizeResult,
	normalizeValue,
	type MariaDbConnectorDataSourceOptions,
	type MariaDbConnectorDriverOptions,
} from '@jeemce/typeorm-mariadb';
import { MariaDbConnectorDriver as DriverSubpath } from '@jeemce/typeorm-mariadb/driver';
import { MariaDbConnectorQueryRunner as QueryRunnerSubpath } from '@jeemce/typeorm-mariadb/query-runner';
import {
	MariaDbConnectorDataSource as DataSourceSubpath,
	buildMariaDbDataSource as buildDataSourceSubpath,
} from '@jeemce/typeorm-mariadb/data-source';

const dataSourceOptions: MariaDbConnectorDataSourceOptions = {
	type: 'mariadb',
	synchronize: false,
};
const driverOptions: MariaDbConnectorDriverOptions = {
	poolOptions: { connectionLimit: 1 },
};
const driver: MariaDbConnectorDriver = new MariaDbConnectorDriver({} as never, driverOptions);
const driverSubpath: DriverSubpath = driver;
const dataSource: MariaDbConnectorDataSource = buildMariaDbDataSource(dataSourceOptions);
const dataSourceSubpath: DataSourceSubpath = dataSource;
const buildDataSourceSubpathResult: DataSourceSubpath = buildDataSourceSubpath(dataSourceOptions);

void MariaDbConnectorQueryRunner;
void createMariaDbDataSource;
void normalizeResult;
void normalizeValue;
void driverSubpath;
void dataSourceSubpath;
void buildDataSourceSubpathResult;
