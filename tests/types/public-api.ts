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
} from '../../dist/index.js';
import { MariaDbConnectorDriver as DriverSubpath } from '../../dist/MariaDbConnectorDriver.js';
import { MariaDbConnectorQueryRunner as QueryRunnerSubpath } from '../../dist/MariaDbConnectorQueryRunner.js';
import {
	MariaDbConnectorDataSource as DataSourceSubpath,
	buildMariaDbDataSource as buildDataSourceSubpath,
} from '../../dist/MariaDbConnectorDataSource.js';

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
