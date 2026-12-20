import { Helpers } from '@global/helpers/helpers';

describe('Helpers.page', () => {
  it('should return exactly one page for the first page', () => {
    expect(Helpers.page('1', 10)).toEqual({ skip: 0, limit: 10, start: 0, end: 9 });
  });

  it('should not overlap or grow on later pages', () => {
    expect(Helpers.page('3', 10)).toEqual({ skip: 20, limit: 10, start: 20, end: 29 });
  });

  it('should treat a missing or invalid page as page 1', () => {
    expect(Helpers.page('abc', 12)).toEqual({ skip: 0, limit: 12, start: 0, end: 11 });
    expect(Helpers.page('0', 12)).toEqual({ skip: 0, limit: 12, start: 0, end: 11 });
  });
});
