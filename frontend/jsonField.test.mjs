import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { json } from '@codemirror/lang-json';
import './testImports.mjs';
const { readJsonPath, parseJsonPath } = await import('./jsonPath.ts');
const { ambiguousPath, jsonFieldAt, timestampPreview } = await import('./jsonField.ts');
const { formatPayload, inspectPayload } = await import('./formatPayload.ts');
const { detailPayload } = await import('./payload.ts');
const { readFragmentPath } = await import('./jsonFragments.ts');

test('mixed JSON keeps byte offsets, original literals and per-fragment paths', () => {
  const raw = '{\r\n"timestamp":1798780632464,"items":[{"a.b":9007199254740993123}],"temperature":24.6}';
  const prefix = '设备🙂\r\n11';
  const text = prefix + raw + '22{"temperature":28.3}END';
  for (const pretty of [true,false]) {
    const {body, fragments, warning} = inspectPayload(text,true,pretty);
    assert.equal(warning,'');
    assert.equal(fragments.length,2);
    assert.equal(fragments[0].raw,raw);
    assert.equal(fragments[0].byteFrom,Buffer.byteLength(prefix));
    assert.equal(fragments[0].byteTo,Buffer.byteLength(prefix + raw));
    for (const [i,f] of fragments.entries()) {
      const part = body.slice(f.from,f.to);
      assert.deepEqual(JSON.parse(part), JSON.parse(f.raw));
      assert.equal(readFragmentPath(fragments,i,'$.temperature').value,[24.6,28.3][i]);
    }
    assert.equal(readFragmentPath(fragments,2,'$.temperature').status,'missing');
    assert(body.includes('9007199254740993123'));
  }
  assert.equal(inspectPayload(text,false,true).valid,false);
});

test('damaged containers never expose children or strings as root fragments', () => {
  for (const input of [
    '11{"packet":{"temperature":24.6}',
    '11{"note":"[1,2]","x":}',
    '11{"items":[{"a":1}],"temperature":}',
    '11[{"temperature":24.6}',
    '11{"packet":{"temperature":24.6}]',
  ]) {
    const result = inspectPayload(input,true,true);
    assert.equal(result.valid,false, input);
    assert.equal(result.body,input);
    assert.equal(formatPayload(input,true).body,input);
  }
  const result = inspectPayload('11{"bad":[1,2],}22{"ok":1}',true,true);
  assert.deepEqual(result.fragments.map(f => f.raw), ['{"ok":1}']);
});

test('binary headers are scanned before UTF-8 decoding and invalid bodies are rejected', () => {
  for (const header of [[0,11],[255,254],[91,88],[123,34]]) {
    const raw = '{"中文":"a}b","n":1798780632464}';
    const bytes = Buffer.concat([Buffer.from(header), Buffer.from(raw), Buffer.from([255])]);
    const {text,binary} = detailPayload({binary:bytes.toString('base64')},'Text');
    const result = inspectPayload(text,true,true,binary);
    const [f] = result.fragments;
    assert.equal(f.byteFrom,2);
    assert.equal(f.byteTo,bytes.length-1);
    assert.equal(f.raw,raw);
    assert.deepEqual(JSON.parse(result.body.slice(f.from,f.to)),JSON.parse(raw));
  }
  assert.equal(detailPayload({binary:'???'},'Text').binary,undefined);
  assert.equal(inspectPayload('{x}'.repeat(2049), true, true).limited,true);
  const invalid = Buffer.from('007b2261223a22ff227d','hex');
  const {text,binary} = detailPayload({binary:invalid.toString('base64')},'Text');
  assert.equal(inspectPayload(text,true,true,binary).valid,false);
  for (const text of ['11{"temp":25','11{"a":invalid}', '[X'.repeat(2000), '{}'.repeat(1025)])
    assert.equal(inspectPayload(text,true,true).valid,false);
});

test('binary detail reuses a single Base64 decode for formatted and raw views', t => {
  const decode = t.mock.method(globalThis,'atob');
  const bytes = Buffer.from('\x00\x0b{"x":1}FF');
  const {text,binary} = detailPayload({binary:bytes.toString('base64')},'Text');
  for (const pretty of [true,false]) {
    const [f] = inspectPayload(text,true,pretty,binary).fragments;
    assert.equal(f.byteFrom,2);
    assert.equal(f.byteTo,bytes.length-2);
  }
  assert.equal(decode.mock.callCount(),1);
});

test('only own JSON properties and nonnegative array indices are addressable', () => {
  const doc = JSON.parse('{"中文":[null,"",false,0],"__proto__":45,"":1}');
  for (const [index, value] of doc.中文.entries())
    assert.deepEqual(readJsonPath(doc, `$.中文[${index}]`), {status:'found', value});
  assert.equal(readJsonPath(doc,'$').value, doc);
  assert.equal(readJsonPath(doc,'$.__proto__').value,45);
  assert.equal(readJsonPath(doc,'$[""]').value,1);
  for (const path of ['$.constructor','$.中文.length','$.中文[4]','$.中文["0"]','$[0]','$.中文[0].x'])
    assert.equal(readJsonPath(doc,path).status,'missing');
  for (const path of ['','a','$..x','$.a()','$[01]','$[-1]','$[1.2]','$[*]','$["\\z"]',"$['a']",'$.a b','$[1+1]'])
    assert.equal(readJsonPath(doc,path).status,'invalid');
});

test('CodeMirror key and value hits round trip through raw and formatted documents', () => {
  const key = 'a.b"/\\';
  const source = `{"id":0,"items":[[],[{"id":9007199254740993123,${JSON.stringify(key)}:"a\\nb","n":1.20e+3}]]}`;
  for (const doc of [source,formatPayload(source,false).body]) {
    const state = EditorState.create({doc, extensions:json()});
    const at = s => jsonFieldAt(state,doc.indexOf(s));
    assert.equal(at('{').path,'$');
    assert.deepEqual(JSON.parse(at('"items"').value),JSON.parse(source).items);
    assert.equal(at('9007199254740993123').path,'$.items[1][0].id');
    assert.equal(jsonFieldAt(state,doc.lastIndexOf('id')).value,'9007199254740993123');
    assert.equal(at('"n"').value,'1.20e+3');
    const field = at('a.b');
    assert.deepEqual(field,at('a\\nb'));
    assert.deepEqual(parseJsonPath(field.path),['items',1,0,key]);
    assert.equal(readJsonPath(JSON.parse(source),field.path).value,'a\nb');
    assert.equal(at(','),undefined);
    assert.equal(at(':'),undefined);
    assert.equal(jsonFieldAt(state,doc.length),undefined);
  }
});

test('first field is immediately available even if the tail needs more parsing', () => {
  const rows = JSON.stringify(Array(50000).fill({x:2}));
  const doc = `{"id":1,"rows":${rows},"id":2}`;
  const state = EditorState.create({doc, extensions:json()});
  const first = jsonFieldAt(state, 2);
  assert.equal(first.value, '1');
  assert.equal(ambiguousPath(doc,first.properties),true);
  let field;
  for(let i=0;i<300;i++) {
    field = jsonFieldAt(state,doc.indexOf('rows'));
    if(field !== null) break;
  }
  assert.equal(field.value,rows);
  assert.equal(ambiguousPath(doc,field.properties),false);
});

test('duplicate keys in an ancestor block only the affected paths', () => {
  const doc = '{"a":{"b":1},"\\u0061":{"b":2},"ok":[{"b":3},{"b":4}],"text":"} \\"a\\":5"}';
  const state = EditorState.create({doc, extensions:json()});
  for(const n of ['1','2','3','4']){
    const field = jsonFieldAt(state, doc.indexOf(':'+n)+1);
    assert.equal(field.value,n);
    assert.equal(ambiguousPath(doc,field.properties),n==='1'||n==='2');
  }
});

test('formatting limits preserve valid JSON and never partially rewrite fragments', () => {
  const nested = (depth, body) => '['.repeat(depth) + body + ']'.repeat(depth);
  const wide = nested(50, '1,'.repeat(11000)+'0');
  for (const text of [nested(10000,'1'),nested(50,'1,'.repeat(50000)+'0'),JSON.stringify('a'.repeat(2*1024*1024))]) {
    for(const tolerant of [true,false]) {
      const result = formatPayload(text,tolerant);
      assert.equal(result.limited,true);
      assert.equal(result.valid,true);
      assert.ok(result.warning);
      assert.equal(result.body,text);
    }
  }
  assert.equal(formatPayload(wide,false).limited,false);
  assert.equal(formatPayload(nested(64,'1'),false).limited,false);
  const mixed = 'prefix '+wide+' / '+wide;
  const result = formatPayload(mixed,true);
  assert.equal(result.limited,true);
  assert.equal(result.valid,false);
  assert.equal(result.body,mixed);
});

test('timestamp hints use local offset at the instant and preserve UTC milliseconds', () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Kathmandu';
    assert.equal(timestampPreview('1704067200').local,'2024-01-01T05:45:00.000+05:45');
    process.env.TZ = 'America/New_York';
    assert.deepEqual(timestampPreview('1704067200123'),{local:'2023-12-31T19:00:00.123-05:00',utc:'2024-01-01T00:00:00.123Z'});
    assert.ok(timestampPreview('1234567890'));
    for (const bad of ['2024-02-31','-1234567890','1704067200.0','12345678901','1e99999999','NaN','999999999999999999'])
      assert.equal(timestampPreview(bad),undefined);
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
