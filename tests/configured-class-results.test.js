const test = require('node:test');
const assert = require('node:assert/strict');
const Class = require('../models/Class');
const { keepConfiguredClassResults } = require('../utils/configuredClassResults');

test('student results exclude subjects not assigned to the matching campus class', async (t) => {
  const originalFindOne = Class.findOne;
  const queriedFilters = [];
  Class.findOne = (filter) => {
    queriedFilters.push(filter);
    return {
      select(fields) {
        assert.equal(fields, 'assignedSubjects');
        return this;
      },
      lean: async () => ({
        assignedSubjects: [{ subjectName: 'Creative Art' }]
      })
    };
  };
  t.after(() => {
    Class.findOne = originalFindOne;
  });

  const resultRows = [
    { className: 'Preparatory', subject: 'Creative Art', total: 75 },
    { className: 'Preparatory', subject: 'Creative Arts', total: 25 }
  ];

  assert.deepEqual(
    await keepConfiguredClassResults(resultRows, 'Lagos'),
    [resultRows[0]]
  );
  assert.equal(queriedFilters.length, 1);
  assert.equal(queriedFilters[0].campus, 'Lagos');
});

test('result rows are hidden when the class has no configured subjects', async (t) => {
  const originalFindOne = Class.findOne;
  Class.findOne = () => ({
    select() { return this; },
    lean: async () => ({ assignedSubjects: [] })
  });
  t.after(() => {
    Class.findOne = originalFindOne;
  });

  const resultRows = [{ className: 'Preparatory', subject: 'Creative Arts' }];
  assert.deepEqual(await keepConfiguredClassResults(resultRows, 'Lagos'), []);
});

test('result rows are hidden when the matching campus class does not exist', async (t) => {
  const originalFindOne = Class.findOne;
  Class.findOne = () => ({
    select() { return this; },
    lean: async () => null
  });
  t.after(() => {
    Class.findOne = originalFindOne;
  });

  assert.deepEqual(
    await keepConfiguredClassResults([{ className: 'Old Class', subject: 'Creative Arts' }], 'Lagos'),
    []
  );
});
