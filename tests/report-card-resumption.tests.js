const test = require('node:test');
const assert = require('node:assert/strict');
const { getNextTermResumption } = require('../utils/reportCardDates');

test('report cards use the next term start from the matching session schedule', () => {
  const secondTermStart = new Date('2027-01-11T00:00:00.000Z');
  const thirdTermStart = new Date('2027-04-19T00:00:00.000Z');
  const session = { secondTermStart, thirdTermStart };

  assert.deepEqual(getNextTermResumption('First Term', session), {
    term: 'Second Term',
    date: secondTermStart
  });
  assert.deepEqual(getNextTermResumption('Second Term', session), {
    term: 'Third Term',
    date: thirdTermStart
  });
});

test('report cards omit resumption when there is no following configured term', () => {
  assert.equal(getNextTermResumption('Third Term', { thirdTermStart: new Date() }), null);
  assert.equal(getNextTermResumption('First Term', {}), null);
});
