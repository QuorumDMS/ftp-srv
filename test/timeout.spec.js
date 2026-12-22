/* eslint no-unused-expressions: 0 */
const {expect} = require('chai');
const net = require('net');
const fs = require('fs');
const nodePath = require('path');
const bunyan = require('bunyan');

const FtpServer = require('../src');
const {getNextPortFactory} = require('../src/helpers/find-port');

describe('Timeout', function () {
  this.timeout(5000);
  const host = '127.0.0.1';
  const idleTimeout = 250;
  let server;
  let port;
  let clientDirectory;

  before(() => {
    clientDirectory = `${process.cwd()}/test_tmp_timeout`;
    if (fs.existsSync(clientDirectory)) {
      fs.readdirSync(clientDirectory).forEach((file) => fs.unlinkSync(nodePath.join(clientDirectory, file)));
      fs.rmdirSync(clientDirectory);
    }
    fs.mkdirSync(clientDirectory);

    return getNextPortFactory(host, 8890, 8899)()
    .then((serverPort) => {
      port = serverPort;
      return getNextPortFactory(host, 8900, 8909)();
    })
    .then((pasvPort) => {
      server = new FtpServer({
        log: bunyan.createLogger({name: 'timeout-test', level: 'fatal'}),
        url: `ftp://${host}:${port}`,
        pasv_url: host,
        pasv_min: pasvPort,
        pasv_max: pasvPort,
        timeout: idleTimeout,
        anonymous: true
      });
      server.on('login', (data, resolve) => resolve({root: clientDirectory}));
      return server.listen();
    });
  });

  after(() => {
    return server.close()
    .then(() => {
      fs.readdirSync(clientDirectory).forEach((file) => fs.unlinkSync(nodePath.join(clientDirectory, file)));
      fs.rmdirSync(clientDirectory);
    });
  });

  function connectControl() {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({host, port});
      const lines = [];
      const waiters = [];
      let buffer = '';
      let closed = false;

      const flush = () => {
        let index;
        while ((index = buffer.indexOf('\r\n')) !== -1) {
          const line = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          if (waiters.length) waiters.shift().resolve(line);
          else lines.push(line);
        }
      };

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        flush();
      });
      socket.on('error', () => {});
      socket.on('close', () => {
        closed = true;
        while (waiters.length) waiters.shift().reject(new Error('Control connection closed'));
      });

      const client = {
        socket,
        nextLine(timeout = 2000) {
          if (lines.length) return Promise.resolve(lines.shift());
          if (closed) return Promise.reject(new Error('Control connection closed'));
          return new Promise((resolveLine, rejectLine) => {
            const timer = setTimeout(() => {
              const index = waiters.findIndex((waiter) => waiter.resolve === resolveLine);
              if (index !== -1) waiters.splice(index, 1);
              rejectLine(new Error('Timed out waiting for a server reply'));
            }, timeout);
            waiters.push({
              resolve: (line) => {
                clearTimeout(timer);
                resolveLine(line);
              },
              reject: (err) => {
                clearTimeout(timer);
                rejectLine(err);
              }
            });
          });
        },
        send(command) {
          socket.write(`${command}\r\n`);
        },
        close() {
          socket.destroy();
        }
      };

      socket.once('connect', () => resolve(client));
      socket.once('error', reject);
    });
  }

  function parsePasvPort(reply) {
    const match = /\(([^)]+)\)/.exec(reply);
    if (!match) throw new Error(`Unexpected PASV reply: ${reply}`);
    const parts = match[1].split(',');
    return Number(parts[parts.length - 2]) * 256 + Number(parts[parts.length - 1]);
  }

  function loginAndOpenData(control) {
    let data;
    return control.nextLine()
    .then((reply) => {
      expect(reply).to.match(/^220/);
      control.send('USER anonymous');
      return control.nextLine();
    })
    .then((reply) => {
      expect(reply).to.match(/^230/);
      control.send('PASV');
      return control.nextLine();
    })
    .then((reply) => {
      expect(reply).to.match(/^227/);
      const dataPort = parsePasvPort(reply);
      return new Promise((resolve, reject) => {
        data = net.createConnection({host, port: dataPort});
        data.once('connect', resolve);
        data.once('error', reject);
      });
    })
    .then(() => data);
  }

  it('keeps the control connection alive during a transfer longer than timeout', () => {
    let control;
    let data;
    return connectControl()
    .then((client) => {
      control = client;
      return loginAndOpenData(control);
    })
    .then((dataSocket) => {
      data = dataSocket;
      control.send('STOR slow.txt');
      return control.nextLine();
    })
    .then((reply) => {
      expect(reply).to.match(/^150/);
      const chunk = Buffer.alloc(1024, 'a');
      const writes = [];
      for (let i = 0; i < 12; i++) {
        writes.push(new Promise((resolve, reject) => {
          setTimeout(() => {
            if (data.destroyed) return reject(new Error('Data connection closed'));
            data.write(chunk, (err) => err ? reject(err) : resolve());
          }, i * 50);
        }));
      }
      return Promise.all(writes);
    })
    .then(() => new Promise((resolve, reject) => {
      data.once('error', reject);
      data.end(resolve);
    }))
    .then(() => control.nextLine())
    .then((reply) => {
      expect(reply).to.match(/^226/);
      const contents = fs.readFileSync(nodePath.join(clientDirectory, 'slow.txt'));
      expect(contents).to.have.length(12 * 1024);
      control.close();
    })
    .catch((err) => {
      if (control) control.close();
      if (data) data.destroy();
      throw err;
    });
  });

  it('closes the connection when a data transfer stalls', () => {
    let control;
    let data;
    return connectControl()
    .then((client) => {
      control = client;
      return loginAndOpenData(control);
    })
    .then((dataSocket) => {
      data = dataSocket;
      control.send('STOR stalled.txt');
      return control.nextLine();
    })
    .then((reply) => {
      expect(reply).to.match(/^150/);
      return control.nextLine(2000);
    })
    .then((reply) => {
      expect(reply).to.match(/^421/);
      control.close();
      data.destroy();
    })
    .catch((err) => {
      if (control) control.close();
      if (data) data.destroy();
      throw err;
    });
  });
});
