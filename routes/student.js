const express = require('express');
const router = express.Router();
const Result = require('../models/Result');
const Student = require('../models/Student');
const Session = require('../models/Session');
const School = require('../models/School');
const Announcement = require('../models/Announcement');
const { requireAuth, requireRole } = require('../middleware/auth');
const { generateReportCard } = require('../utils/pdfGenerator');
const { getNextTermResumption } = require('../utils/reportCardDates');
const { getCanonicalClassName } = require('../utils/className');
const { keepConfiguredClassResults } = require('../utils/configuredClassResults');

function buildStudentIdentifierFilters(student) {
  const filters = [];

  if (student?.studentID) {
    const escapedStudentID = String(student.studentID).trim();
    if (escapedStudentID) {
      filters.push({ studentID: escapedStudentID });
      filters.push({ studentID: new RegExp(`^${escapedStudentID.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    }
  }

  if (student?._id) {
    const studentRef = student._id.toString();
    filters.push({ studentRef: studentRef });
    filters.push({ studentRef: student._id });
    filters.push({ studentID: studentRef });
  }

  if (student?.fullName) {
    const fullName = String(student.fullName).trim();
    if (fullName) {
      const escapedName = fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filters.push({ studentName: fullName });
      filters.push({ studentName: new RegExp(`^${escapedName}$`, 'i') });
    }
  }

  return filters;
}

function deduplicateResults(results) {
  // Keep only one record per subject (prefer the explicitly published record).
  const seen = new Map();
  const statusRank = { published: 3, approved: 2, sent: 1, draft: 0 };
  for (const r of results) {
    const key = `${r.subject}|${r.term}|${r.session}`;
    const existing = seen.get(key);
    if (!existing || (statusRank[r.status] ?? 0) > (statusRank[existing.status] ?? 0)) {
      seen.set(key, r);
    }
  }
  return [...seen.values()].sort((a, b) => a.subject.localeCompare(b.subject));
}

function publishedResultsFilter() {
  return { $or: [{ status: 'published' }, { published: true }] };
}

async function findStudentResults(student, { campus, term, session } = {}) {
  const identifierFilters = buildStudentIdentifierFilters(student);
  if (!identifierFilters.length) {
    return [];
  }

  const conditions = [
    { $or: identifierFilters },
    publishedResultsFilter()
  ];
  if (campus) conditions.push({ campus });
  if (term) conditions.push({ term });
  if (session) conditions.push({ session });

  const results = await Result.find({ $and: conditions }).sort({ subject: 1 });
  const configuredResults = await keepConfiguredClassResults(results, campus);
  return deduplicateResults(configuredResults);
}

async function calculateStudentClassPosition(student, { className, term, session, campus }) {
  const normalizedClassName = className || student?.currentClass;
  const normalizedTerm = term || 'First Term';
  const normalizedSession = session || student?.currentSession;
  const normalizedCampus = campus || student?.campus || null;

  if (!student?.studentID || !normalizedClassName || !normalizedTerm || !normalizedSession || !normalizedCampus) {
    return null;
  }

  const classResults = await Result.find({
    className: normalizedClassName,
    term: normalizedTerm,
    session: normalizedSession,
    ...publishedResultsFilter(),
    campus: normalizedCampus
  }).sort({ total: -1 });

  const configuredClassResults = await keepConfiguredClassResults(classResults, normalizedCampus);
  if (!configuredClassResults.length) {
    return null;
  }

  const studentAverages = configuredClassResults.reduce((acc, result) => {
    const studentKey = result.studentID || result.studentRef || result.studentName;
    if (!studentKey) {
      return acc;
    }

    if (!acc[studentKey]) {
      acc[studentKey] = { total: 0, count: 0 };
    }

    acc[studentKey].total += Number(result.total || 0);
    acc[studentKey].count += 1;
    return acc;
  }, {});

  const averages = Object.entries(studentAverages)
    .map(([studentKey, data]) => ({
      studentKey,
      average: data.total / Math.max(data.count, 1)
    }))
    .sort((a, b) => b.average - a.average);

  const studentIndex = averages.findIndex((entry) => entry.studentKey === student.studentID || entry.studentKey === student.fullName || entry.studentKey === String(student._id));
  if (studentIndex >= 0) {
    return studentIndex + 1;
  }

  const studentResults = await Result.find({
    studentID: student.studentID,
    className: normalizedClassName,
    term: normalizedTerm,
    session: normalizedSession,
    campus: normalizedCampus,
    ...publishedResultsFilter()
  }).sort({ total: -1 });

  const configuredStudentResults = await keepConfiguredClassResults(studentResults, normalizedCampus);
  if (!configuredStudentResults.length) {
    return null;
  }

  const studentTotal = configuredStudentResults.reduce((sum, result) => sum + Number(result.total || 0), 0);
  const studentAverage = studentTotal / Math.max(configuredStudentResults.length, 1);
  const rankedStudents = Object.values(studentAverages).map((data) => data.total / Math.max(data.count, 1));

  return rankedStudents.filter((average) => average > studentAverage).length + 1;
}

// All student routes require authentication and student role
router.use(requireAuth);
router.use(requireRole('student'));

// Student Portal
router.get('/portal', async (req, res) => {
  try {
    const user = req.session.user;
    const student = await Student.findById(user.id);
    
    if (!student) {
      return res.redirect('/login?error=Student not found');
    }
    
    const activeSession = await Session.getActiveSession(req.session.campus);
    const campus = req.session.campus || student.campus || null;
    const currentTerm = activeSession?.currentTerm || 'First Term';
    const currentSession = activeSession?.sessionName || student.currentSession || '';
    const currentResults = currentSession
      ? await findStudentResults(student, { campus, term: currentTerm, session: currentSession })
      : [];
    
    // Calculate subject positions
    for (const result of currentResults) {
      const subjectResults = await Result.find({
        className: result.className,
        subject: result.subject,
        term: result.term,
        session: result.session,
        ...publishedResultsFilter(),
        campus: req.session.campus
      }).sort({ total: -1 });
      
      result.subjectPosition = subjectResults.findIndex(r => r.studentID === result.studentID) + 1;
    }
    
    const selectedTerm = currentResults[0]?.term || currentTerm;
    const selectedSession = currentResults[0]?.session || currentSession;
    const classPosition = await calculateStudentClassPosition(student, {
      className: currentResults[0]?.className || student.currentClass,
      term: selectedTerm,
      session: selectedSession,
      campus: req.session.campus
    });
    
    // Calculate statistics
    const totalSubjects = currentResults.length;
    const totalMarks = currentResults.reduce((sum, result) => sum + result.total, 0);
    const averageScore = totalSubjects > 0 ? (totalMarks / totalSubjects).toFixed(2) : 0;
    
    // Grade distribution
    const gradeDistribution = currentResults.reduce((acc, result) => {
      acc[result.grade] = (acc[result.grade] || 0) + 1;
      return acc;
    }, {});
    
    // Get announcements for students
    const announcements = await Announcement.find({
      isActive: true,
      targetAudience: { $in: ['all', 'students'] },
      campus: req.session.campus
    }).sort({ createdAt: -1 }).limit(5);
    
    // Get login announcements from session
    const loginAnnouncements = req.session.announcements || [];
    delete req.session.announcements; // Clear after showing
    
    res.render('pages/student/portal', {
      title: 'Student Portal',
      student,
      currentResults,
      activeSession,
      announcements,
      loginAnnouncements,
      currentTerm,
      currentSession,
      debugInfo: {
        studentID: student.studentID,
        resultCount: currentResults.length,
        campus: req.session.campus,
        currentTerm,
        currentSession
      },
      stats: {
        totalSubjects,
        totalMarks,
        averageScore,
        gradeDistribution,
        classPosition
      }
    });
  } catch (error) {
    console.error('Error loading student portal:', error);
    res.render('pages/error', { title: 'Error', message: 'Unable to load portal', error });
  }
});

// View All Results - UPDATED for new status system
router.get('/results', async (req, res) => {
  try {
    const user = req.session.user;
    const student = await Student.findById(user.id);
    
    if (!student) {
      return res.redirect('/login?error=Student not found');
    }
    
    const campus = req.session.campus || student.campus || null;
    const activeSession = await Session.getActiveSession(campus);
    const currentTerm = activeSession?.currentTerm || 'First Term';
    const currentSession = activeSession?.sessionName || student.currentSession || '';
    const hasTermFilter = Object.prototype.hasOwnProperty.call(req.query, 'term');
    const hasSessionFilter = Object.prototype.hasOwnProperty.call(req.query, 'session');
    const selectedTerm = hasTermFilter ? String(req.query.term || '').trim() : currentTerm;
    const selectedSession = hasSessionFilter ? String(req.query.session || '').trim() : currentSession;

    const studentLookup = { $or: buildStudentIdentifierFilters(student) };

    // Keep history searchable, but never offer terms or sessions with only unpublished scores.
    const publishedFilter = {
      $and: [
        studentLookup,
        publishedResultsFilter(),
        ...(campus ? [{ campus }] : [])
      ]
    };
    const availableTerms = await Result.distinct('term', {
      ...publishedFilter
    });
    const availableSessions = await Result.distinct('session', {
      ...publishedFilter
    });
    if (currentTerm) availableTerms.push(currentTerm);
    if (currentSession) availableSessions.push(currentSession);
    const filterTerms = [...new Set(availableTerms)].sort();
    const filterSessions = [...new Set(availableSessions)].sort();

    const hasExplicitFilters = hasSessionFilter || hasTermFilter;
    const hasCurrentSession = hasExplicitFilters || Boolean(currentSession);
    const resultsFilter = {
      $and: [
        studentLookup,
        publishedResultsFilter(),
        ...(campus ? [{ campus }] : []),
        ...(selectedTerm ? [{ term: selectedTerm }] : []),
        ...(selectedSession ? [{ session: selectedSession }] : [])
      ]
    };
    const queriedResults = hasCurrentSession
      ? await Result.find(resultsFilter).sort({ subject: 1 })
      : [];
    const configuredResults = await keepConfiguredClassResults(queriedResults, campus);
    const results = deduplicateResults(configuredResults);
    
    // Calculate subject positions
    for (const result of results) {
      const subjectResults = await Result.find({
        className: result.className,
        subject: result.subject,
        term: result.term,
        session: result.session,
        ...publishedResultsFilter(),
        campus: req.session.campus
      }).sort({ total: -1 });
      
      result.subjectPosition = subjectResults.findIndex(r => r.studentID === result.studentID) + 1;
    }
    
    // Group results by term and session
    const groupedResults = results.reduce((acc, result) => {
      const key = `${result.session}-${result.term}`;
      if (!acc[key]) {
        acc[key] = {
          session: result.session,
          term: result.term,
          results: []
        };
      }
      acc[key].results.push(result);
      return acc;
    }, {});
    
    // Calculate class positions for each group
    for (const group of Object.values(groupedResults)) {
      group.classPosition = await calculateStudentClassPosition(student, {
        className: group.results[0].className,
        term: group.term,
        session: group.session,
        campus: req.session.campus
      });
    }
    
    res.render('pages/student/results', {
      title: 'My Results',
      student,
      groupedResults,
      availableTerms: filterTerms,
      availableSessions: filterSessions,
      selectedTerm,
      selectedSession,
      currentSession
    });
  } catch (error) {
    console.error('Error loading student results:', error);
    res.render('pages/error', { title: 'Error', message: 'Unable to load results', error });
  }
});

// Download Result PDF - UPDATED for new grading system
router.get('/results/download', async (req, res) => {
  try {
    const user = req.session.user;
    const student = await Student.findById(user.id);
    const { term, session } = req.query;
    
    if (!student) {
      return res.status(404).send('Student not found');
    }
    
    const campus = req.session.campus || student.campus || null;
    student.currentClass = await getCanonicalClassName(student.currentClass, campus);
    const activeSession = await Session.getActiveSession(campus);
    const selectedTerm = term || activeSession?.currentTerm || 'First Term';
    const selectedSession = session || activeSession?.sessionName || student.currentSession || '';
    const filteredResults = selectedSession
      ? await findStudentResults(student, {
          campus,
          term: selectedTerm,
          session: selectedSession
        })
      : [];

    if (filteredResults.length === 0) {
      return res.status(404).send('No published results found for the specified term and session');
    }

    const [school, termSchedule] = await Promise.all([
      School.findOne({ campus }),
      Session.findOne({ sessionName: selectedSession, campus })
    ]);
    const classPosition = await calculateStudentClassPosition(student, {
      className: filteredResults[0]?.className || student.currentClass,
      term: selectedTerm,
      session: selectedSession,
      campus: req.session.campus
    });

    const pdfParams = {
      student,
      results: filteredResults,
      classResults: [],
      school,
      campus: req.session.campus,
      term: selectedTerm,
      session: selectedSession,
      classPosition,
      resumption: getNextTermResumption(selectedTerm, termSchedule)
    };

    generateReportCard(res, pdfParams);
    
  } catch (error) {
    console.error('Error generating PDF:', error);
    res.status(500).send('Error generating PDF');
  }
});

// Student Profile
router.get('/profile', async (req, res) => {
  try {
    const user = req.session.user;
    const student = await Student.findById(user.id);
    
    if (!student) {
      return res.redirect('/login?error=Student not found');
    }
    
    res.render('pages/student/profile', {
      title: 'My Profile',
      student
    });
  } catch (error) {
    console.error('Error loading student profile:', error);
    res.render('pages/error', { title: 'Error', message: 'Unable to load profile', error });
  }
});

// Update Password
router.post('/profile/password', async (req, res) => {
  try {
    const user = req.session.user;
    const { currentPassword, newPassword, confirmPassword } = req.body;
    
    const student = await Student.findById(user.id);
    if (!student) {
      return res.redirect('/student/profile?error=Student not found');
    }
    
    // Verify current password
    const isValidPassword = await student.comparePassword(currentPassword);
    if (!isValidPassword) {
      return res.redirect('/student/profile?error=Current password is incorrect');
    }
    
    // Check if new passwords match
    if (newPassword !== confirmPassword) {
      return res.redirect('/student/profile?error=New passwords do not match');
    }
    
    // Update password
    student.password = newPassword;
    await student.save();
    
    res.redirect('/student/profile?success=Password updated successfully');
  } catch (error) {
    console.error('Error updating password:', error);
    res.redirect('/student/profile?error=Failed to update password');
  }
});

module.exports = router;
