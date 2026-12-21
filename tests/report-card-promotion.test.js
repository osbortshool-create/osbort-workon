const test = require('node:test');
const assert = require('node:assert/strict');
const { getReportCardPromotionText } = require('../utils/pdfGenerator');

test('report cards show promotion information only in Third Term', () => {
  assert.equal(getReportCardPromotionText('First Term', 'Prep'), null);
  assert.equal(getReportCardPromotionText('Second Term', 'Prep'), null);
  assert.equal(getReportCardPromotionText('Third Term', 'Prep'), 'Promoted to: KG 1');
  assert.equal(getReportCardPromotionText(' third term ', 'Unknown Class'), 'Will be promoted to next class');
});
