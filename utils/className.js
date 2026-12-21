const Class = require('../models/Class');

async function getCanonicalClassName(className, campus) {
  const storedName = String(className || '').trim();
  if (!storedName || !campus) return className;

  const escapedName = storedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const classRecord = await Class.findOne({
    campus,
    className: new RegExp(`^${escapedName}$`, 'i')
  }).select('className').lean();

  return classRecord ? classRecord.className : className;
}

module.exports = { getCanonicalClassName };
