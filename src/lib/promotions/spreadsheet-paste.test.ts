import { describe, expect, it } from 'vitest';
import { spreadsheetPatches } from './spreadsheet-paste';

describe('promotion spreadsheet paste', () => {
  it('parses quoted cells, UK dates and multiple selected rows', () => {
    expect(spreadsheetPatches('price\tstart\topen\tbrand\r\n89p\t1/12/2026\tYes\t"Mixed\tBrand"\r\n\t2026-12-02\tNo\tAnother', 2)).toEqual([
      { price: '89p', start: '2026-12-01', open: true, brand: 'Mixed\tBrand' },
      { price: '', start: '2026-12-02', open: false, brand: 'Another' },
    ]);
  });

  it('clears a single blank cell and ignores one trailing line break', () => {
    expect(spreadsheetPatches('price\n""\n', 1)).toEqual([{ price: '' }]);
  });

  it('rejects row count mismatches and invalid dates without applying partial data', () => {
    expect(() => spreadsheetPatches('price\n89p', 2)).toThrow(/exactly one/);
    expect(() => spreadsheetPatches('start\n30/02/2026', 1)).toThrow(/row 2/);
    expect(() => spreadsheetPatches('price\tprice\n89p\t99p', 1)).toThrow(/unique/);
  });
});
