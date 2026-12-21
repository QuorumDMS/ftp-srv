/* eslint no-unused-expressions: 0 */
const {expect} = require('chai');
const fs = require('fs');
const FtpServer = require('../src');

describe('Random port support', function () {
	const randomPort = 0;
	let listeningPort = 0;
	let server;
	before( (done) => {
		server = new FtpServer({
			log: {
				info({port}) {
					listeningPort = port;
				},
				debug() {}
			},
			url: `ftp://127.0.0.1:${randomPort}`,
			pasv_url: '192.168.1.1',
			pasv_min: 8881,
			greeting: ['Welcome', 'to', 'the', 'jungle!'],
			tls: {
				key: fs.readFileSync(`${__dirname}/cert/server.key`),
				cert: fs.readFileSync(`${__dirname}/cert/server.crt`),
				ca: fs.readFileSync(`${__dirname}/cert/server.csr`)
			},
			file_format: 'ep',
			anonymous: 'sillyrabbit'
		});
		server.listen().then(done).catch(done);
	});
	after(() => server.close());
	describe('Server events', () => {
		it('should emmit the assigned port on listen event', () => {
			expect(listeningPort).to.be.above(0);
		});
	});
});
