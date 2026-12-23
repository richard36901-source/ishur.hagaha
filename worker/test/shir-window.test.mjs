
/* 23/12: the hard window ignores the narrower configured hours, and never opens on Shabbat or after 20:30 */
import { test as t2312 } from 'node:test';
import assert2312 from 'node:assert/strict';
import { sendWindowState as sw2312, hardWindowState as hw2312, setSendWindow as set2312 } from '../shir.js';
t2312('hardWindowState: 20:00 on a weekday is open although cfg closes at 19:00; 20:40 and Shabbat stay closed', () => {
  set2312({ start: '09:00', end: '19:00', fri_end: '13:00' });
  try {
    const wed2000 = new Date('2026-12-23T18:00:00Z'), wed2040 = new Date('2026-12-23T18:40:00Z'), sat = new Date('2026-12-26T10:00:00Z');
    assert2312.equal(sw2312(wed2000).open, false);
    assert2312.equal(hw2312(wed2000).open, true);
    assert2312.equal(hw2312(wed2040).open, false);
    assert2312.equal(hw2312(sat).open, false);
    assert2312.equal(sw2312(wed2000).open, false, 'the configured hours are back after the call');
  } finally { set2312(null); }
});
