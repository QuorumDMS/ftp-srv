/* eslint no-unused-expressions: 0 */
const {expect} = require('chai');
const net = require('net');

const FtpServer = require('../../src');
const {normalizeLogger} = require('../../src/helpers/logger');

describe('normalizeLogger', () => {
  it('returns loggers that already implement child() untouched', () => {
    const logger = {child: () => logger, info: () => {}};
    expect(normalizeLogger(logger)).to.equal(logger);
  });

  it('wraps console-like loggers and maps missing levels to fallbacks', () => {
    const calls = [];
    const custom = {
      debug: (...args) => calls.push(['debug', args]),
      info: (...args) => calls.push(['info', args]),
      warn: (...args) => calls.push(['warn', args]),
      error: (...args) => calls.push(['error', args])
    };

    const logger = normalizeLogger(custom);
    logger.trace('trace message');
    logger.debug('debug message');
    logger.info('info message');
    logger.warn('warn message');
    logger.error('error message');
    logger.fatal('fatal message');

    expect(calls).to.deep.equal([
      ['debug', ['trace message']],
      ['debug', ['debug message']],
      ['info', ['info message']],
      ['warn', ['warn message']],
      ['error', ['error message']],
      ['error', ['fatal message']]
    ]);
  });

  it('supports child() on wrapped loggers', () => {
    const calls = [];
    const logger = normalizeLogger({log: (...args) => calls.push(args)});

    const child = logger.child({id: 'connection-id'});
    expect(child).to.equal(logger);
    child.info('hello');
    expect(calls).to.deep.equal([['hello']]);
  });

  it('does not throw when no matching level method exists', () => {
    const logger = normalizeLogger({});
    expect(() => logger.error('ignored')).to.not.throw();
  });
});

describe('FtpServer custom logger', () => {
  it('accepts a logger without child()', () => {
    const silent = {debug: () => {}, info: () => {}, warn: () => {}, error: () => {}};
    const server = new FtpServer({
      url: 'ftp://127.0.0.1:8899',
      log: silent,
      endOnProcessSignal: false
    });

    return server.listen()
    .then(() => new Promise((resolve, reject) => {
      const port = server.server.address().port;
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.destroy();
      });
      socket.once('close', resolve);
      socket.once('error', reject);
    }))
    .then(() => server.close());
  });
});
