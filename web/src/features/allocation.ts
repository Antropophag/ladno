import type { Allocation } from '../lib/api';

export type AllocationValue='recorder'|Allocation[];
export function normalizeAllocation(value:unknown):AllocationValue {
  if(value==null||value==='recorder')return 'recorder';
  if(Array.isArray(value))return value as Allocation[];
  return Object.entries(value as Record<string,number>).map(([user_id,share_bps])=>({user_id:Number(user_id),share_bps}));
}
