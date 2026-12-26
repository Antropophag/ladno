import {describe,expect,it} from 'vitest';
import {safeReturnPath} from './returnPath';
const origin='http://127.0.0.1:8087';
describe('safe authentication return',()=>{
 it('keeps local deep route and query',()=>expect(safeReturnPath('/presets/2?proposal=3',origin)).toBe('/presets/2?proposal=3'));
 it.each(['https://evil.test/today','//evil.test/today','/\\evil.test/today','javascript:alert(1)','/login','/api/export/json',null])('rejects unsafe or non-screen destination %s',path=>expect(safeReturnPath(path,origin)).toBe('/today'));
});
