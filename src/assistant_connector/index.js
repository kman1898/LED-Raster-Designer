#!/usr/bin/env node
// The connector: an MCP client starts this and talks to it over stdin and
// stdout, one JSON-RPC message a line, and every request goes on to LED
// Raster Designer, open on this same computer, at its /mcp address. Only
// Node itself is used; there is nothing to install.
//
// Where the app is and the key to it come from assistant.json, the small
// file the app keeps in its own settings folder (assistant_link.py). It is
// read again for every request, so an app started again, or a new key, just
// works. With the app closed, or its connection off, the lists are answered
// from offline.json (what this copy of the app has, written into the bundle
// by assistant_bundle.py) and a tool answers in a plain sentence what to do.
//
// Nothing but MCP messages may go to stdout; anything else goes to stderr.
'use strict';

const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const readline = require('readline');

const OFFLINE = JSON.parse(fs.readFileSync(path.join(__dirname, 'offline.json'), 'utf8'));
const META = 'io.modelcontextprotocol/';
const NAMED = { 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri' };
// The app gives up on a call by itself, well before this.
const WAIT_MS = 10 * 60 * 1000;

const CLOSED = 'LED Raster Designer is not open. Ask the person to open it on this computer, then try again.';
const OFF = 'The connection is off. Ask the person to open Help, Connect an assistant, in LED Raster Designer and turn it on, then try again.';
const LOST = 'LED Raster Designer stopped answering before it was done. Read the show again before trying again: the change may or may not have been made.';

// ── The app ────────────────────────────────────────────────────────────

function settingsFile() {
    // (the tests' own)
    if (process.env.LRD_ASSISTANT_FILE) return process.env.LRD_ASSISTANT_FILE;
    const home = os.homedir();
    const base = process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
        : process.platform === 'win32' ? (process.env.APPDATA || home) : path.join(home, '.config');
    return path.join(base, OFFLINE.settingsFolder, 'assistant.json');
}

function running(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// The key is only ever sent to this computer itself.
function onThisComputer(host) {
    const name = host.replace(/^\[|\]$/g, '');
    if (name === 'localhost' || name === '::1' || /^127(\.\d{1,3}){3}$/.test(name)) return true;
    return Object.values(os.networkInterfaces()).some(list => (list || []).some(a => a.address === name));
}

function settings() {
    try {
        const said = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
        return said && typeof said === 'object' ? said : null;
    } catch (_) { return null; }
}

// { url, key }, or { why } it cannot be reached.
function findApp() {
    const said = settings();
    if (!said) return { why: OFF };
    if (!said.url || !running(said.pid)) return { why: CLOSED };
    if (said.on !== true || !said.key) return { why: OFF };
    let url;
    try { url = new URL(said.url); } catch (_) { return { why: CLOSED }; }
    if (!/^https?:$/.test(url.protocol) || !onThisComputer(url.hostname)) return { why: CLOSED };
    return { url, key: String(said.key) };
}

// A header's value: plain, or in the =?base64?...?= form where it is not.
function headerText(value) {
    const text = String(value);
    return /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(text) && !text.startsWith('=?base64?') ? text
        : `=?base64?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

let settled = null;            // the version an initialize handshake settled on
const open = new Map();        // the id of a request under way -> how to end it
const keyOf = (id) => `${typeof id} ${id}`;

function headersFor(msg, key, length) {
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    const named = (params._meta || {})[META + 'protocolVersion'];
    const out = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
                  'Content-Length': length, Authorization: `Bearer ${key}` };
    if (named !== undefined) {
        out['MCP-Protocol-Version'] = headerText(named);
        out['Mcp-Method'] = headerText(msg.method);
        const name = params[NAMED[msg.method]];
        if (typeof name === 'string') out['Mcp-Name'] = headerText(name);
    } else if (settled && msg.method !== 'initialize') {
        out['MCP-Protocol-Version'] = settled;
    }
    return out;
}

// The app's answer: { status, body }, { why } or { canceled }.
function ask(msg) {
    const app = findApp();
    if (app.why) return Promise.resolve(app);
    return new Promise((resolve) => {
        const body = Buffer.from(JSON.stringify(msg), 'utf8');
        const lib = app.url.protocol === 'https:' ? https : http;
        let reached = false;
        const req = lib.request(app.url, {
            method: 'POST', headers: headersFor(msg, app.key, body.length),
            // the app signs its own certificate, and the address is this computer
            rejectUnauthorized: false, agent: false,
        }, (res) => {
            const parts = [];
            res.on('data', d => parts.push(d));
            res.on('error', () => resolve({ why: LOST }));
            res.on('end', () => {
                const text = Buffer.concat(parts).toString('utf8');
                try { resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }); }
                // something else has the app's old port
                catch (_) { resolve({ why: CLOSED }); }
            });
        });
        req.on('socket', s => s.once('connect', () => { reached = true; }));
        req.on('error', () => resolve({ why: reached ? LOST : CLOSED }));
        req.setTimeout(WAIT_MS, () => req.destroy());
        if (msg.id !== undefined) open.set(keyOf(msg.id), () => { resolve({ canceled: true }); req.destroy(); });
        req.end(body);
    });
}

// ── Without the app ────────────────────────────────────────────────────

const failure = (code, message, data) => ({ error: { code, message, ...(data ? { data } : {}) } });

function offline(msg, why) {
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    const version = (params._meta || {})[META + 'protocolVersion'];
    const modern = version !== undefined && OFFLINE.modern.includes(version);
    if (version !== undefined && !modern && !OFFLINE.legacy.includes(version)) {
        return failure(-32022, 'Unsupported protocol version',
            { supported: [...OFFLINE.modern, ...OFFLINE.legacy], requested: String(version) });
    }
    const about = { capabilities: OFFLINE.capabilities, instructions: OFFLINE.instructions };
    const lists = {
        'tools/list': { tools: (settings() || {}).every_tool === true ? OFFLINE.everyTool : OFFLINE.tools },
        'resources/list': { resources: OFFLINE.resources },
        'resources/templates/list': { resourceTemplates: [] },
        'prompts/list': { prompts: OFFLINE.prompts },
    };
    let result;
    if (msg.method === 'initialize' && !modern) {
        const asked = params.protocolVersion;
        result = { protocolVersion: OFFLINE.legacy.includes(asked) ? asked : OFFLINE.legacy[0],
                   serverInfo: OFFLINE.serverInfo, ...about };
    } else if (msg.method === 'ping' && !modern) {
        result = {};
    } else if (msg.method === 'server/discover' && modern) {
        result = { supportedVersions: [...OFFLINE.modern, ...OFFLINE.legacy], ...about };
    } else if (Object.prototype.hasOwnProperty.call(lists, msg.method)) {
        result = lists[msg.method];
    } else if (msg.method === 'tools/call') {
        result = { content: [{ type: 'text', text: why }], isError: true };
    } else if (msg.method === 'resources/read' || msg.method === 'prompts/get') {
        return failure(-32603, why);
    } else {
        return failure(-32601, `Method not found: ${msg.method}`);
    }
    if (!modern) return { result };
    const list = msg.method !== 'tools/call' ? { ttlMs: 0, cacheScope: 'private' } : {};
    return { result: { resultType: 'complete', ...result, ...list, _meta: { [META + 'serverInfo']: OFFLINE.serverInfo } } };
}

// ── The client ─────────────────────────────────────────────────────────

function say(message) {
    process.stdout.write(JSON.stringify(message) + '\n');
}

// The list of tools is another one once the person picks the short or the
// full one in the app, or the app is updated: a client that opened with a
// handshake is told. (The newer protocol asks again by itself: ttlMs.)
const LOOK_MS = 1000;
let listFor = null;
const listNow = () => { const s = settings(); return s && `${s.version} ${s.every_tool === true}`; };

function watchList() {
    if (listFor === null) fs.watchFile(settingsFile(), { interval: LOOK_MS, persistent: false }, () => {
        const now = listNow();
        // (null: the file is being written, or the app was never set up)
        if (now === null || now === listFor) return;
        listFor = now;
        say({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    });
    listFor = listNow() || '';
}

async function take(line) {
    let msg;
    try { msg = JSON.parse(line); } catch (_) {
        say({ jsonrpc: '2.0', id: null, ...failure(-32700, 'The line is not JSON') });
        return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
        // (an answer to something: this never asks anything)
        if (msg && !Array.isArray(msg) && ('result' in msg || 'error' in msg)) return;
        say({ jsonrpc: '2.0', id: (msg && msg.id) || null, ...failure(-32600, 'One JSON-RPC 2.0 message a line') });
        return;
    }
    if (msg.id === undefined) {
        const end = msg.method === 'notifications/cancelled' && msg.params && open.get(keyOf(msg.params.requestId));
        if (end) end();
        return;                // the app waits for no other notification
    }
    const got = await ask(msg);
    open.delete(keyOf(msg.id));
    if (got.canceled) return;
    let answer;
    // refused at the door (off, or a key changed this moment)
    if (got.why || got.status === 401 || got.status === 403) answer = offline(msg, got.why || OFF);
    else if (got.body && (got.body.result || got.body.error)) answer = got.body.result ? { result: got.body.result } : { error: got.body.error };
    else answer = failure(-32603, 'The app gave no answer');
    if (msg.method === 'initialize' && answer.result) {
        settled = answer.result.protocolVersion;
        answer.result.capabilities = { ...answer.result.capabilities, tools: { listChanged: true } };
        watchList();
    }
    say({ jsonrpc: '2.0', id: msg.id, ...answer });
}

process.stdout.on('error', () => process.exit(0));
// Ends once every answer is out. On macOS and Linux a long one is still
// being written when say() returns, and exit() would cut it off.
const leave = () => process.stdout.write('', () => process.exit(0));
let waiting = 0;
let ended = false;
readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
    .on('line', (line) => {
        if (!line.trim()) return;
        waiting += 1;
        take(line).catch(e => process.stderr.write(`${e && e.stack}\n`)).finally(() => {
            waiting -= 1;
            if (ended && !waiting) leave();
        });
    })
    .on('close', () => {
        // the client is gone; what is under way has a moment to finish
        ended = true;
        if (!waiting) leave();
        setTimeout(() => process.exit(0), 5000).unref();
    });
