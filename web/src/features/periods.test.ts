import { describe, expect, it } from 'vitest';
import {periodBounds,shiftDay} from './periods';
describe('calendar periods use inclusive UI / exclusive API boundaries',()=>{
  it('rolls December into next year',()=>expect(periodBounds('month','2026-12-31',0,'','')).toEqual({from:'2026-12-01',to:'2027-01-01'}));
  it('starts weeks on Monday even across years',()=>expect(periodBounds('week','2027-01-03',0,'','')).toEqual({from:'2026-12-28',to:'2027-01-04'}));
  it('makes a selected single day inclusive',()=>expect(periodBounds('custom','2026-11-18',0,'2026-11-18','2026-11-18')).toEqual({from:'2026-11-18',to:'2026-11-19'}));
  it('handles leap day without host timezone effects',()=>expect(shiftDay('2028-02-28',1)).toBe('2028-02-29'));
});
