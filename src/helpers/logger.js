const LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];

const FALLBACKS = {
  trace: ['debug', 'verbose', 'log', 'info', 'trace'],
  debug: ['debug', 'verbose', 'log', 'info'],
  info: ['info', 'log'],
  warn: ['warn', 'error', 'log'],
  error: ['error', 'warn', 'log'],
  fatal: ['fatal', 'error', 'warn', 'log']
};

function findMethod(logger, level) {
  const candidates = FALLBACKS[level] || [level];
  for (const candidate of candidates) {
    if (typeof logger[candidate] === 'function') {
      return logger[candidate];
    }
  }
  return null;
}

function wrapLogger(logger) {
  const wrapper = {};

  LEVELS.forEach((level) => {
    wrapper[level] = (...args) => {
      const method = findMethod(logger, level);
      if (!method) return;
      return method.apply(logger, args);
    };
  });

  wrapper.child = () => wrapper;
  return wrapper;
}

/**
 * Normalizes a logger option into an object with the bunyan API used internally
 * (`.child()` plus the standard level methods). Loggers that already implement
 * `.child()` are returned untouched. Simpler loggers, such as `console`, are
 * wrapped so that missing level methods fall back to the closest available one.
 */
function normalizeLogger(logger) {
  if (!logger) {
    throw new TypeError('Logger must be an object with logging methods');
  }
  if (typeof logger.child === 'function') return logger;
  return wrapLogger(logger);
}

module.exports = {normalizeLogger};
