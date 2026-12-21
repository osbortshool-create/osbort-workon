function getNextTermResumption(term, session) {
  const nextTermByTerm = {
    'First Term': { term: 'Second Term', dateField: 'secondTermStart' },
    'Second Term': { term: 'Third Term', dateField: 'thirdTermStart' }
  };
  const nextTerm = nextTermByTerm[term];
  if (!nextTerm || !session || !session[nextTerm.dateField]) return null;

  return {
    term: nextTerm.term,
    date: session[nextTerm.dateField]
  };
}

module.exports = { getNextTermResumption };
