const Class = require('../models/Class');

async function keepConfiguredClassResults(results, campus) {
  if (!Array.isArray(results) || results.length === 0) {
    return [];
  }
  if (!campus) {
    return [];
  }

  const classNames = [...new Set(results
    .map(result => String(result.className || '').trim())
    .filter(Boolean))];
  const classRecords = await Promise.all(classNames.map(className => {
    const escapedName = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return Class.findOne({
      campus,
      className: new RegExp(`^${escapedName}$`, 'i')
    }).select('assignedSubjects').lean();
  }));
  const configuredSubjectsByClass = new Map();

  classNames.forEach((className, index) => {
    const configuredSubjects = classRecords[index]?.assignedSubjects || [];
    configuredSubjectsByClass.set(
      className.toLowerCase(),
      new Set(configuredSubjects
        .map(subject => String(subject.subjectName || '').trim().toLowerCase())
        .filter(Boolean))
    );
  });

  return results.filter(result => {
    const configuredSubjects = configuredSubjectsByClass.get(
      String(result.className || '').trim().toLowerCase()
    );
    return Boolean(configuredSubjects && configuredSubjects.has(
      String(result.subject || '').trim().toLowerCase()
    ));
  });
}

module.exports = { keepConfiguredClassResults };
